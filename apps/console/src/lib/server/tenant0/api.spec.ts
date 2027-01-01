import { Kofra, KofraError } from '@kofra/api';
import { contractChecked } from '@kofra/api/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAKE, FakeStorage } from '../../../../e2e/fake-storage.js';
import { readTenant0, type Tenant0Config } from '../config.js';
import { FileError, type PutTarget } from '../files.js';
import { StorageError, createStorageClient } from '../storage/client.js';
import type { LogEvent } from '../../../../../../packages/worker-observability/log-event.js';
import { tokenKey } from '../tokens.js';
import { declaredLength } from '../uploads.js';
import { LOCAL_TOKEN, Tenant0Api } from './api.js';
import { PART_SIZE } from '../stored-files.js';
import { Tenant0Files } from './files.js';

const T0 = Date.UTC(2026, 0, 2, 9);
const freezeClock = () => vi.useFakeTimers({ now: T0, toFake: ['Date'] });
afterEach(() => {
	vi.useRealTimers();
});

function setup(requestId?: string) {
	const fake = new FakeStorage();
	const cfg = readTenant0({
		ACCESS_TEAM_DOMAIN: 'example-team.cloudflareaccess.com',
		ACCESS_AUD: 'a'.repeat(64),
		ALLOWED_EMAILS: 'owner@example.com',
		STORAGE_ORIGIN: `http://${FAKE.host}`,
		STORAGE_HOST: FAKE.host,
		STORAGE_KEY_ID: FAKE.consoleKeyId,
		STORAGE_SECRET: FAKE.consoleSecret,
		STORAGE_ADMIN_TOKEN: FAKE.adminToken,
		PROTECTED_BUCKETS: 'nntune'
	}) as Tenant0Config;
	if (typeof cfg === 'string') throw new Error(cfg);
	cfg.storage.upstream = { fetch: fake.fetch };
	const storage = createStorageClient(cfg.storage);
	const tenant = new Tenant0Api(cfg, storage, { requestId });
	const checked = contractChecked(tenant.fetch);
	const api = new Kofra({
		token: LOCAL_TOKEN,
		baseUrl: 'https://api.kofra.app',
		fetch: checked.fetch,
		maxRetries: 0
	});
	const files = new Tenant0Files(tenant, storage, tokenKey(cfg.storage.secret));
	return { fake, cfg, tenant, storage, api, files, problems: checked.problems };
}

async function code(p: Promise<unknown>): Promise<string> {
	try {
		await p;
	} catch (err) {
		if (err instanceof KofraError) return err.code;
		if (err instanceof FileError) return `file:${err.status}`;
		throw err;
	}
	throw new Error('expected a refusal');
}

it('keeps the storage provider error text out of the answer and the log', async () => {
	const requestId = '0123456789abcdef-AMS';
	const { storage, tenant, files } = setup(requestId);
	const signedUrl = 'https://storage.example.test/object?X-Amz-Signature=synthetic-signature';
	const storageErr = new StorageError(500, signedUrl);
	const typedWithErrorFields = {
		event: 'tenant0-error' as const,
		requestId,
		problemId: 'req_t0_synthetic',
		status: storageErr.status,
		name: storageErr.name,
		code: storageErr.code
	};
	// @ts-expect-error A typed variable carrying storage error name/code must not satisfy LogEvent.
	const refusedVariable: LogEvent = typedWithErrorFields;
	// @ts-expect-error Spreading a StorageError into a log object must not satisfy LogEvent.
	const refusedSpread: LogEvent = {
		event: 'tenant0-error',
		requestId,
		problemId: 'req_t0_synthetic',
		...storageErr
	};
	void [refusedVariable, refusedSpread];
	vi.spyOn(storage, 'listBuckets').mockRejectedValue(storageErr);
	vi.spyOn(storage, 'list').mockRejectedValue(storageErr);
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	try {
		const response = await tenant.fetch('https://api.kofra.app/v1/buckets', {
			headers: { Authorization: `Bearer ${LOCAL_TOKEN}` }
		});
		const problem = await response.json<{ code: string; request_id: string }>();
		expect(problem.code).toBe('internal_error');
		expect(JSON.stringify(problem)).not.toContain('synthetic-signature');
		expect(problem.request_id).toMatch(/^req_t0[0-9a-f]{20}$/);
		expect(response.headers.get('Kofra-Request-Id')).toBe(problem.request_id);
		expect(log).toHaveBeenCalledExactlyOnceWith(
			JSON.stringify({
				event: 'tenant0-error',
				requestId,
				problemId: problem.request_id,
				status: 500
			})
		);
		const shown = await files.list('files', '').catch((e: unknown) => e);
		expect(shown).toBeInstanceOf(FileError);
		expect(JSON.stringify([(shown as FileError).message, shown])).not.toContain(
			'synthetic-signature'
		);
	} finally {
		log.mockRestore();
	}
});

it('keeps its secrets out of a storage refusal', async () => {
	const { storage } = setup();
	const refusals = await Promise.all([
		storage.grant(FAKE.ownerKeyId, 'no-such-bucket', 'rw').catch((e: unknown) => e),
		storage.list('no-such-bucket').catch((e: unknown) => e)
	]);
	for (const err of refusals) {
		expect(err).toBeInstanceOf(StorageError);
		const shown = JSON.stringify([(err as StorageError).message, err]);
		expect(shown).not.toContain(FAKE.adminToken);
		expect(shown).not.toContain(FAKE.consoleSecret);
	}
});

const stream = (bytes: Uint8Array) =>
	new ReadableStream<Uint8Array>({
		start(c) {
			c.enqueue(bytes);
			c.close();
		}
	});

it('leaves bulk deletion unconfirmed when the storage deadline expires', async () => {
	const { cfg } = setup();
	const fetchWithTimeout = vi.fn(
		async (_request: Request, _timeoutMs: number): Promise<Response> => {
			throw new DOMException('Timed out', 'TimeoutError');
		}
	);
	const fetch = vi.fn(async () => new Response(null, { status: 500 }));
	const storage = createStorageClient({ ...cfg.storage, upstream: { fetch, fetchWithTimeout } });
	const result = await storage.deleteVersions('scratch', [{ key: 'note.txt', generation: 'g_1' }]);
	expect(fetchWithTimeout).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ method: 'POST' }),
		20_000
	);
	expect(fetch).not.toHaveBeenCalled();
	expect(result.get('note.txt')).toBe('unknown');
});

it('passes storage timeouts as numbers and keeps uploads on the untimed transport', async () => {
	const { cfg } = setup();
	const fetchWithTimeout = vi.fn<(request: Request, timeoutMs: number) => Promise<Response>>(
		async () => new Response(null, { status: 204 })
	);
	const fetch = vi.fn(async (request: Request) => {
		expect(await request.text()).toBe('synthetic file');
		return new Response(null, { status: 204 });
	});
	const localTimeout = vi.spyOn(AbortSignal, 'timeout');
	const storage = createStorageClient({ ...cfg.storage, upstream: { fetch, fetchWithTimeout } });
	try {
		await storage.listBuckets();
		await storage.listKeys();
		await storage.deleteBucket('demo-bucket');
		const data = new TextEncoder().encode('synthetic file');
		await storage.putNew('demo-bucket', 'fixture.txt', stream(data), data.length, 'text/plain');

		expect(
			fetchWithTimeout.mock.calls.map(([request, timeoutMs]) => [request.method, timeoutMs])
		).toEqual([
			['GET', 20_000],
			['GET', 20_000],
			['DELETE', 20_000]
		]);
		expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ method: 'PUT' }));
		expect(localTimeout).not.toHaveBeenCalled();
	} finally {
		localTimeout.mockRestore();
	}
});

describe('tenant0 transport: the contract over the storage service', () => {
	it('answers account, buckets, keys, usage and events within the contract', async () => {
		const { api, problems, fake } = setup();
		const account = await api.account.get();
		expect(account).toMatchObject({
			id: 'ws_0',
			state: 'active',
			s3_endpoint: `https://${FAKE.host}`
		});
		const buckets = await api.buckets.list();
		expect(buckets.data.map((b) => b.name)).toEqual(['files', 'scratch']);
		expect(buckets.data[0]!.object_count).toBe(234);
		const keys = await api.keys.list();
		expect(keys.data.map((k) => k.id).sort()).toEqual(
			[FAKE.appKeyId, FAKE.consoleKeyId, FAKE.ownerKeyId].sort()
		);
		expect(keys.data.every((k) => k.name === null && !('secret_access_key' in k))).toBe(true);
		const usage = await api.usage.get();
		expect(usage.object_count).toBe(235);
		expect((await api.usage.buckets()).data.map((b) => b.bucket)).toEqual(['files', 'nntune']);
		expect((await api.usage.days()).data).toEqual([]);
		expect((await api.events.list()).data).toEqual([]);
		expect(problems).toEqual([]);
		expect(fake.calls.some((c) => c.includes('/_admin/status'))).toBe(false);
	});

	it('creates a bucket as real data and opens it for the console', async () => {
		const { api, fake, problems } = setup();
		expect((await api.buckets.create({ body: { name: 'new-bucket' } })).name).toBe('new-bucket');
		expect(fake.keys.get(FAKE.consoleKeyId)!.grants.get('new-bucket')).toBe('rw');
		expect((await api.buckets.get({ bucket: 'new-bucket' })).stored_bytes).toBe(0);
		expect(await code(api.buckets.create({ body: { name: 'files' } }))).toBe(
			'bucket_already_exists'
		);
		expect(await code(api.buckets.create({ body: { name: 'Bad_Name' } }))).toBe(
			'invalid_bucket_name'
		);
		expect(problems).toEqual([]);
	});

	it('never deletes a protected bucket, and sends no delete for one', async () => {
		const { api, fake } = setup();
		expect(await code(api.buckets.delete({ bucket: 'files', dry_run: true }))).toBe(
			'role_forbidden'
		);
		expect(await code(api.buckets.delete({ bucket: 'files' }))).toBe('role_forbidden');
		expect(await code(api.buckets.delete({ bucket: 'nntune' }))).toBe('role_forbidden');
		expect(fake.calls.filter((c) => c.startsWith('DELETE'))).toEqual([]);
		expect(fake.buckets.has('files')).toBe(true);
	});

	it('deletes an empty bucket only, after a plan', async () => {
		const { api, fake, problems } = setup();
		const plan = await api.buckets.delete({ bucket: 'scratch', dry_run: true });
		expect(plan).toMatchObject({ dry_run: true, operation: 'buckets.delete', reversible: false });
		await api.buckets.delete({ bucket: 'scratch' });
		expect(fake.buckets.has('scratch')).toBe(false);
		await api.buckets.create({ body: { name: 'busy' } });
		fake.buckets.get('busy')!.uploads.set('u1', { key: 'k', type: 't', parts: new Map() });
		expect(await code(api.buckets.delete({ bucket: 'busy', dry_run: true }))).toBe(
			'bucket_not_empty'
		);
		await api.buckets.create({ body: { name: 'full' } });
		fake.buckets
			.get('full')!
			.objects.set('a', { body: new Uint8Array(1), type: 't', etag: '"x"', modified: 0 });
		expect(await code(api.buckets.delete({ bucket: 'full' }))).toBe('bucket_not_empty');
		expect(fake.buckets.has('full')).toBe(true);
		// Emptied, but it once held a file: the service keeps it, and the console says so.
		fake.buckets.get('full')!.objects.clear();
		fake.buckets.get('full')!.held = true;
		const err = await api.buckets.delete({ bucket: 'full' }).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(KofraError);
		expect((err as KofraError).code).toBe('bucket_not_empty');
		expect((err as KofraError).problem.detail).toContain('has held a file or a multipart upload');
		expect(await code(api.buckets.delete({ bucket: 'nntune-x' }))).toBe('bucket_not_found');
		expect(problems).toEqual([]);
	});

	it('creates a key with mixed access, shows the secret once, and never hands out a partial key', async () => {
		const { api, fake, problems } = setup();
		const key = await api.keys.create({
			body: {
				grants: [
					{ bucket: 'files', access: 'read' },
					{ bucket: 'scratch', access: 'read_write' }
				]
			}
		});
		expect(key.secret_access_key).toBeTruthy();
		expect(Object.fromEntries(fake.keys.get(key.id)!.grants)).toEqual({
			files: 'ro',
			scratch: 'rw'
		});
		const listed = (await api.keys.list()).data.find((k) => k.id === key.id)!;
		expect(listed.grants).toEqual(
			expect.arrayContaining([
				{ bucket: 'files', access: 'read' },
				{ bucket: 'scratch', access: 'read_write' }
			])
		);
		await api.buckets.create({ body: { name: 'extra' } });
		const wide = await api.keys.create({
			body: {
				grants: [
					{ bucket: 'files', access: 'read' },
					{ bucket: 'scratch', access: 'read_write' },
					{ bucket: 'extra', access: 'read_write' }
				]
			}
		});
		expect(fake.calls.filter((c) => c === `POST /_admin/keys/${wide.id}/grants`)).toHaveLength(1);
		expect(Object.fromEntries(fake.keys.get(wide.id)!.grants)).toEqual({
			files: 'ro',
			scratch: 'rw',
			extra: 'rw'
		});
		fake.buckets.set('fail-grant', {
			name: 'fail-grant',
			id: 'b_fail',
			created: 0,
			objects: new Map(),
			uploads: new Map(),
			held: false
		});
		const before = fake.keys.size;
		expect(
			await code(
				api.keys.create({
					body: {
						grants: [
							{ bucket: 'files', access: 'read' },
							{ bucket: 'fail-grant', access: 'read_write' }
						]
					}
				})
			)
		).toBe('internal_error');
		expect(fake.keys.size).toBe(before);
		expect(
			await code(api.keys.create({ body: { grants: [{ bucket: 'nope', access: 'read' }] } }))
		).toBe('bucket_not_found');
		await api.keys.update({
			key_id: key.id,
			body: { grants: [{ bucket: 'files', access: 'read_write' }] }
		});
		expect(fake.keys.get(key.id)!.grants.get('files')).toBe('rw');
		expect(
			await code(
				api.keys.update({ key_id: key.id, body: { grants: [{ bucket: 'files', access: 'read' }] } })
			)
		).toBe('grant_narrowing_refused');
		expect(problems).toEqual([]);
	});

	it("revokes keys, but never the console's own", async () => {
		const { api, fake, problems } = setup();
		expect(await code(api.keys.revoke({ key_id: FAKE.consoleKeyId, dry_run: true }))).toBe(
			'role_forbidden'
		);
		expect(await code(api.keys.revoke({ key_id: FAKE.consoleKeyId }))).toBe('role_forbidden');
		expect(fake.keys.has(FAKE.consoleKeyId)).toBe(true);
		expect(await api.keys.revoke({ key_id: FAKE.ownerKeyId, dry_run: true })).toMatchObject({
			operation: 'keys.revoke'
		});
		await api.keys.revoke({ key_id: FAKE.ownerKeyId });
		expect(fake.keys.has(FAKE.ownerKeyId)).toBe(false);
		expect(await code(api.keys.revoke({ key_id: 'AKVLNOSUCHKEY0000000' }))).toBe('key_not_found');
		expect(problems).toEqual([]);
	});

	it('sends no access key ID that is not one', async () => {
		const { storage, fake } = setup();
		await expect(storage.revokeKey(`${FAKE.ownerKeyId}/grants`)).rejects.toMatchObject({
			code: 'NoSuchAccessKey'
		});
		await expect(storage.grant(`${FAKE.ownerKeyId}/x`, 'files', 'rw')).rejects.toMatchObject({
			code: 'NoSuchAccessKey'
		});
		expect(fake.calls).toEqual([]);
	});

	it('refuses to delete the workspace', async () => {
		const { api } = setup();
		expect(await code(api.account.delete({ dry_run: true }))).toBe('role_forbidden');
		expect(await code(api.account.delete())).toBe('role_forbidden');
	});

	it('presigns downloads the service accepts, and only those', async () => {
		freezeClock();
		const { api, fake, problems } = setup();
		const p = await api.objects.presign({
			body: { bucket: 'files', key: 'docs/readme.txt', method: 'GET', expires_in_seconds: 300 }
		});
		expect(p.url).toMatch(
			new RegExp(`^http://${FAKE.host}/files/docs/readme\\.txt\\?X-Amz-Algorithm=`)
		);
		const ok = await fake.fetch(new Request(p.url));
		expect(ok.status).toBe(200);
		expect(await ok.text()).toBe('Read me first.\n');
		expect((await fake.fetch(new Request(p.url.replace('readme', 'readmf')))).status).toBe(403);
		fake.now = () => T0 + 301_000;
		expect((await fake.fetch(new Request(p.url))).status).toBe(403);
		expect(
			await code(
				api.objects.presign({
					body: { bucket: 'files', key: 'nope.txt', method: 'GET', expires_in_seconds: 60 }
				})
			)
		).toBe('not_found');
		expect(
			await code(
				api.objects.presign({
					body: {
						bucket: 'nntune',
						key: 'library/track.flac',
						method: 'GET',
						expires_in_seconds: 60
					}
				})
			)
		).toBe('bucket_not_found');
		expect(problems).toEqual([]);
	});

	it('reports counters that are still being rebuilt', async () => {
		const { tenant, fake } = setup();
		fake.seeded = false;
		expect((await tenant.usage()).seeded).toBe(false);
	});

	it('never shows a list cut at the page cap as complete', async () => {
		const { cfg } = setup();
		let page = 0;
		const fetch = async (request: Request) =>
			new URL(request.url).searchParams.has('uploads')
				? new Response(
						`<R><IsTruncated>true</IsTruncated><NextKeyMarker>u_${++page}</NextKeyMarker></R>`
					)
				: Response.json({
						seeded: true,
						buckets: [],
						next_after: `b_${++page}`,
						keys: [],
						next: `k_${page}`
					});
		const storage = createStorageClient({
			...cfg.storage,
			upstream: { fetch, fetchWithTimeout: fetch }
		});
		expect(await storage.usage()).toMatchObject({ seeded: true, capped: true });
		expect((await storage.openUploads('files', 5)).capped).toBe(true);
		expect((await storage.listKeys()).capped).toBe(true);
	});

	it('past the key list cap, does what it can and never passes for complete', async () => {
		const { api, files, fake, problems } = setup();
		fake.crowd('keys');
		expect(await files.access('files')).toBe('read_write');
		expect(await api.keys.revoke({ key_id: FAKE.ownerKeyId, dry_run: true })).toMatchObject({
			dry_run: true
		});
		expect(await code(api.keys.revoke({ key_id: 'AKVLZZZZZZZZZZZZ0080' }))).toBe('internal_error');
		const first = await api.keys.list({ limit: 50 });
		const second = await api.keys.list({ limit: 50, cursor: first.next_cursor! });
		expect([first.data.length, second.data.length]).toEqual([50, 10]);
		expect(await code(api.keys.list({ cursor: second.next_cursor! }))).toBe('internal_error');
		expect(await api.buckets.delete({ bucket: 'scratch', dry_run: true })).toMatchObject({
			summary: expect.stringContaining('there are too many to count'),
			totals: { keys: 0 }
		});
		expect(problems).toEqual([]);
	});

	it('past the key list cap, still knows its exact access when its own key was not read', async () => {
		const { files, fake } = setup();
		const { grants } = fake.keys.get(FAKE.consoleKeyId)!;
		grants.set('scratch', 'ro');
		fake.crowd('first-keys');
		const neighbour = 'AKVLCONSOLE0000000000';
		fake.keys.set(neighbour, {
			id: neighbour,
			secret: 'neighbour',
			created: 0,
			grants: new Map([['nntune', 'rw']])
		});
		expect(await files.access('files')).toBe('read_write');
		expect(await files.access('scratch')).toBe('read');
		expect(await files.access('nntune')).toBe(null);
		expect((await files.otherBuckets()).map((b) => b.name)).toEqual(['nntune']);
		const upload = (bucket: string) =>
			code(files.startUpload(bucket, 'x.txt', 1, 'text/plain', 'https://console.example'));
		expect([await upload('scratch'), await upload('nntune')]).toEqual(['file:403', 'file:404']);
		expect(fake.calls.filter((c) => !c.startsWith('GET'))).toEqual([]);

		await files.connect('files', 'read');
		await files.connect('scratch', 'read_write');
		expect(await files.access('scratch')).toBe('read_write');
		expect(Object.fromEntries(grants)).toEqual({ files: 'rw', scratch: 'rw' });
		expect(fake.calls.filter((c) => !c.startsWith('GET'))).toEqual([
			`POST /_admin/keys/${FAKE.consoleKeyId}/grants`
		]);
	});

	it('past the usage cap, knows which bucket it did not count', async () => {
		const { tenant, fake } = setup();
		expect(await tenant.countsCapped('scratch')).toBe(false);
		tenant.forget();
		fake.crowd('buckets');
		expect(await tenant.countsCapped()).toBe(true);
		expect(await tenant.countsCapped('files')).toBe(false);
		expect(await tenant.countsCapped('scratch')).toBe(true);
	});
});

describe('tenant0 files', () => {
	it('lists folders and files a page at a time', async () => {
		const { files } = setup();
		const root = await files.list('files', '');
		expect(root.folders.map((f) => f.name)).toEqual(['docs', 'many', 'photos']);
		expect(root.files.map((f) => f.name)).toEqual(['notes.txt']);
		const first = await files.list('files', 'many/');
		expect(first.files).toHaveLength(200);
		expect(first.next).toBeTruthy();
		const second = await files.list('files', 'many/', first.next!);
		expect(second.files).toHaveLength(30);
		expect(second.next).toBeNull();
		expect(await code(files.list('nntune', ''))).toBe('file:404');
		expect(await code(files.list('files', '../'))).toBe('file:400');
	});

	it('uploads a small file once, under a token bound to bucket, name and size', async () => {
		const { files, fake } = setup();
		const body = new TextEncoder().encode('hello');
		const t = await files.startUpload(
			'files',
			'up/hello.txt',
			body.length,
			'text/plain',
			'https://console.example'
		);
		expect(t.method).toBe('PUT');
		if (t.method !== 'PUT') return;
		const unsized = new Request(t.url, {
			method: 'PUT',
			body: stream(body),
			duplex: 'half'
		} as RequestInit);
		expect(() => declaredLength(unsized)).toThrow(expect.objectContaining({ status: 411 }));
		const token = new URL(t.url).searchParams.get('t');
		const g = await files.uploadGrant('files', token, 'put');
		expect(await code(files.uploadGrant('scratch', token, 'put'))).toBe('file:403');
		expect(await code(files.uploadGrant('files', `${token}x`, 'put'))).toBe('file:403');
		expect(await code(files.uploadGrant('files', token, 'multipart'))).toBe('file:403');
		expect(await code(files.putObject(g, stream(body), body.length + 1))).toBe('file:400');
		await files.putObject(g, stream(body), body.length);
		expect(
			new TextDecoder().decode(fake.buckets.get('files')!.objects.get('up/hello.txt')!.body)
		).toBe('hello');
		expect(
			await code(files.startUpload('files', 'up/hello.txt', 5, 'text/plain', 'https://c'))
		).toBe('file:409');
		expect(await code(files.putObject(g, stream(body), body.length))).toBe('file:409');
	});

	it('uploads a large file in parts of the exact size', async () => {
		const { files, fake } = setup();
		const size = PART_SIZE + 5;
		const t = await files.startUpload(
			'files',
			'big.bin',
			size,
			'application/octet-stream',
			'https://c'
		);
		expect(t).toMatchObject({ method: 'MULTIPART', part_count: 2, part_size: PART_SIZE });
		if (t.method !== 'MULTIPART') return;
		const g = await files.uploadGrant('files', t.token, 'multipart');
		expect(await code(files.putPart(g, 2, stream(new Uint8Array(4)), 4))).toBe('file:400');
		expect(await code(files.putPart(g, 3, stream(new Uint8Array(5)), 5))).toBe('file:400');
		const one = await files.putPart(g, 1, stream(new Uint8Array(PART_SIZE).fill(7)), PART_SIZE);
		const two = await files.putPart(g, 2, stream(new Uint8Array(5).fill(9)), 5);
		expect(await code(files.complete(g, [{ part: 1, etag: one!.etag }]))).toBe('file:400');
		const both = [
			{ part: 1, etag: one!.etag },
			{ part: 2, etag: two!.etag }
		];
		const objects = fake.buckets.get('files')!.objects;
		objects.set('big.bin', { body: new Uint8Array(1), type: 't', etag: '"x"', modified: 0 });
		expect(await code(files.complete(g, both))).toBe('file:409');
		objects.delete('big.bin');
		await files.complete(g, both);
		expect(fake.buckets.get('files')!.objects.get('big.bin')!.body.length).toBe(size);
	});

	it('uses 16 MiB parts through the console limit and tells users to split larger files', async () => {
		const { files } = setup();
		const maxBytes = 167_772_160_000;
		const start = (size: number) =>
			files.startUpload('files', 'big.bin', size, 'application/octet-stream', 'https://c');
		await expect(start(maxBytes)).resolves.toMatchObject({
			method: 'MULTIPART',
			part_count: 10_000,
			part_size: 16 * 1024 ** 2
		});
		await expect(start(maxBytes + 1)).rejects.toMatchObject({
			status: 413,
			message: 'The console uploads files up to 156.25 GiB using 16 MiB parts.',
			hint: 'Split larger files and upload the pieces separately.'
		});
	});

	it('deletes exactly the files the confirmation listed, at the versions it showed', async () => {
		const { files, fake } = setup();
		const c = await files.confirmDelete('files', ['notes.txt', 'docs/readme.txt', 'gone.txt']);
		expect(c.items.map((i) => i.key)).toEqual(['notes.txt', 'docs/readme.txt']);
		expect(c.missing).toEqual(['gone.txt']);
		expect(
			await code(
				files.deleteFiles(
					'files',
					[...c.items, { ...c.items[0]!, key: 'photos/beach.jpg' }],
					c.token
				)
			)
		).toBe('file:403');
		expect(await code(files.deleteFiles('files', c.items.slice(0, 1), c.token))).toBe('file:403');
		expect(await code(files.deleteFiles('scratch', c.items, c.token))).toBe('file:403');
		expect(fake.buckets.get('files')!.objects.has('notes.txt')).toBe(true);
		// Stored again with the same bytes: another version.
		const { objects } = fake.buckets.get('files')!;
		objects.set('docs/readme.txt', { ...objects.get('docs/readme.txt')! });
		const r = await files.deleteFiles('files', c.items, c.token);
		expect(r).toEqual({ deleted: ['notes.txt'], skipped: ['docs/readme.txt'], unconfirmed: [] });
		expect(objects.has('docs/readme.txt')).toBe(true);
		objects.set('notes.txt', { ...objects.get('docs/readme.txt')! });
		expect((await files.deleteFiles('files', c.items, c.token)).deleted).toEqual([]);
		expect(objects.has('notes.txt')).toBe(true);
		expect(await code(files.confirmDelete('files', []))).toBe('file:400');
		expect(
			await code(
				files.confirmDelete(
					'files',
					Array.from({ length: 26 }, (_, i) => `f${i}`)
				)
			)
		).toBe('file:400');
	});

	it('deletes nothing on storage that names no version, or takes none', async () => {
		const { files, fake } = setup();
		const c = await files.confirmDelete('files', ['notes.txt']);
		fake.old = true;
		expect(await code(files.confirmDelete('files', ['notes.txt']))).toBe('file:501');
		expect(await code(files.deleteFiles('files', c.items, c.token))).toBe('file:501');
		expect(fake.buckets.get('files')!.objects.has('notes.txt')).toBe(true);
		const { url } = (await files.startUpload('files', 'new.txt', 1, '', 'https://c')) as PutTarget;
		const g = await files.uploadGrant('files', new URL(url).searchParams.get('t'), 'put');
		await files.putObject(g, stream(new Uint8Array(1)), 1);
		expect(fake.buckets.get('files')!.objects.has('new.txt')).toBe(true);
	});

	it('does not say what a delete did when its answer is lost', async () => {
		const { files, fake, cfg } = setup();
		const c = await files.confirmDelete('files', ['notes.txt']);
		cfg.storage.upstream.fetch = async (request) => {
			const res = await fake.fetch(request);
			if (new URL(request.url).searchParams.has('delete')) throw new TypeError('lost');
			return res;
		};
		const lost = { deleted: [], skipped: [], unconfirmed: ['notes.txt'] };
		expect(await files.deleteFiles('files', c.items, c.token)).toEqual(lost);
	});

	it('still aborts a multipart upload after its token expired, and nothing else', async () => {
		freezeClock();
		const { files, fake, tenant, storage, cfg } = setup();
		const t = await files.startUpload(
			'files',
			'left.bin',
			PART_SIZE * 2,
			'application/octet-stream',
			'https://c'
		);
		if (t.method !== 'MULTIPART') throw new Error('expected multipart');
		const later = new Tenant0Files(
			tenant,
			storage,
			tokenKey(cfg.storage.secret),
			() => T0 + 13 * 3600_000
		);
		expect(await code(later.uploadGrant('files', t.token, 'multipart'))).toBe('file:403');
		const g = await later.uploadGrant('files', t.token, 'multipart', { expired: true });
		expect(fake.buckets.get('files')!.uploads.size).toBe(1);
		await later.abort(g);
		expect(fake.buckets.get('files')!.uploads.size).toBe(0);
		expect(
			await code(later.uploadGrant('files', `${t.token}x`, 'multipart', { expired: true }))
		).toBe('file:403');
	});

	it('lists and stops exactly the stale unfinished uploads shown', async () => {
		freezeClock();
		const { files, fake, api, tenant, storage, cfg } = setup();
		await api.buckets.create({ body: { name: 'left' } });
		await files.startUpload(
			'left',
			'a.bin',
			PART_SIZE * 2,
			'application/octet-stream',
			'https://c'
		);
		expect(await files.openUploads('left')).toMatchObject({
			stale: 0,
			recent: 1,
			capped: false,
			empty: true
		});
		const almost = new Tenant0Files(
			tenant,
			storage,
			tokenKey(cfg.storage.secret),
			() => T0 + 12.5 * 3600_000
		);
		expect(await almost.openUploads('left')).toMatchObject({ stale: 0, recent: 1 });
		const later = new Tenant0Files(
			tenant,
			storage,
			tokenKey(cfg.storage.secret),
			() => T0 + 14 * 3600_000
		);
		const shown = await later.openUploads('left');
		expect(shown).toMatchObject({ stale: 1, recent: 0, empty: true });
		expect(await code(api.buckets.delete({ bucket: 'left', dry_run: true }))).toBe(
			'bucket_not_empty'
		);
		fake.buckets.get('left')!.uploads.set('old2', { key: 'b.bin', type: 't', parts: new Map() });
		expect(await code(later.stopOpenUploads('left', shown.token))).toBe('file:409');
		expect(await code(later.stopOpenUploads('left', 'forged'))).toBe('file:409');
		const again = await later.openUploads('left');
		expect(again.stale).toBe(2);
		expect(await later.stopOpenUploads('left', again.token)).toEqual({
			stopped: 2,
			failed: 0,
			unreachable: 0,
			left: 0
		});
		expect(fake.buckets.get('left')!.uploads.size).toBe(0);
		// Nothing open any more: the dry run passes; the service still keeps a bucket that once
		// opened an upload, and says so.
		expect(await api.buckets.delete({ bucket: 'left', dry_run: true })).toMatchObject({
			dry_run: true,
			summary: expect.stringContaining('never held a file or a multipart upload')
		});
		expect(await code(api.buckets.delete({ bucket: 'left' }))).toBe('bucket_not_empty');
		expect((await files.openUploads('files')).empty).toBe(false);
	});

	it('counts an upload with an unreadable start time as just started', async () => {
		freezeClock();
		const { fake, tenant, cfg } = setup();
		const upload = { key: 'old.bin', type: 't', parts: new Map(), initiated: T0 - 14 * 3600_000 };
		fake.buckets.get('files')!.uploads.set('u1', upload);
		const garbled = createStorageClient({
			...cfg.storage,
			upstream: {
				async fetch(request) {
					const res = await fake.fetch(request);
					if (request.method !== 'GET' || !new URL(request.url).searchParams.has('uploads'))
						return res;
					const xml = (await res.text()).replace(/<Initiated>[^<]*</, '<Initiated>garbled<');
					return new Response(xml, res);
				}
			}
		});
		const files = new Tenant0Files(tenant, garbled, tokenKey(cfg.storage.secret));
		expect(await files.openUploads('files')).toMatchObject({ stale: 0, recent: 1 });
	});

	it('stops no unfinished upload in a bucket it can only read', async () => {
		freezeClock();
		const { files, fake } = setup();
		await files.connect('nntune', 'read');
		const upload = { key: 'old.bin', type: 't', parts: new Map(), initiated: T0 - 14 * 3600_000 };
		fake.buckets.get('nntune')!.uploads.set('u1', upload);
		const shown = await files.openUploads('nntune');
		expect(shown.stale).toBe(1);
		expect(await code(files.stopOpenUploads('nntune', shown.token))).toBe('file:403');
		expect(fake.buckets.get('nntune')!.uploads.size).toBe(1);
	});

	it('confirms and deletes 25 files with long paths', async () => {
		const { files, fake } = setup();
		const b = fake.buckets.get('files')!;
		const keys = Array.from({ length: 25 }, (_, i) => `${'deep/'.repeat(40)}file-${i}.bin`);
		for (const k of keys)
			b.objects.set(k, {
				body: new Uint8Array(1),
				type: 't',
				etag: `"${'e'.repeat(32)}"`,
				modified: 0
			});
		const c = await files.confirmDelete('files', keys);
		expect(c.token.length).toBeLessThan(400);
		const r = await files.deleteFiles('files', c.items, c.token);
		expect(r.deleted).toHaveLength(25);
	});

	it('opens an empty bucket the counters do not list yet', async () => {
		const { files, fake } = setup();
		fake.buckets.set('fresh', {
			name: 'fresh',
			id: 'b_fresh',
			created: 0,
			objects: new Map(),
			uploads: new Map(),
			held: false
		});
		expect((await files.otherBuckets()).map((b) => b.name)).not.toContain('fresh');
		await files.connect('fresh', 'read_write');
		expect(await files.access('fresh')).toBe('read_write');
	});

	it('connects a bucket read-only, then widens it; never narrows', async () => {
		const { files, fake } = setup();
		expect((await files.otherBuckets()).map((b) => b.name)).toEqual(['nntune']);
		await files.connect('nntune', 'read');
		expect(await files.access('nntune')).toBe('read');
		expect((await files.list('nntune', 'library/')).files.map((f) => f.name)).toEqual([
			'track.flac'
		]);
		expect(await code(files.startUpload('nntune', 'x.txt', 1, 'text/plain', 'https://c'))).toBe(
			'file:403'
		);
		expect(await code(files.confirmDelete('nntune', ['library/track.flac']))).toBe('file:403');
		await files.connect('nntune', 'read_write');
		expect(fake.keys.get(FAKE.consoleKeyId)!.grants.get('nntune')).toBe('rw');
		await files.connect('nntune', 'read');
		expect(fake.keys.get(FAKE.consoleKeyId)!.grants.get('nntune')).toBe('rw');
		expect(await code(files.connect('no-such', 'read'))).toBe('file:404');
	});
});
