import { createHash } from 'node:crypto';
import { Kofra } from '@kofra/api';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WorkspaceSummary } from './account/types.js';
import { FileError } from './files.js';
import { LiveFiles } from './live-files.js';
import { PART_SIZE } from './stored-files.js';
import { tokenKey } from './tokens.js';

const ORIGIN = 'https://console.example.test';
const STORAGE = 'https://storage.example.test';
const NOW = Date.UTC(2026, 0, 2, 9);
const secret = 'synthetic-key-for-tests-only';

interface Stored {
	bytes: Uint8Array;
	type: string;
	modified: string;
	headers?: Record<string, string>;
}

beforeEach(() => {
	// The Workers runtime has MD5 here; Node does not.
	const digest = crypto.subtle.digest.bind(crypto.subtle);
	vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (name, data) =>
		name === 'MD5'
			? new Uint8Array(
					createHash('md5')
						.update(data as Uint8Array)
						.digest()
				).buffer
			: digest(name, data)
	);
});
afterEach(() => vi.restoreAllMocks());

const etagOf = (b: Uint8Array) => `"${createHash('md5').update(b).digest('hex')}"`;
const xml = (body: string, status = 200) => new Response(body, { status });

/** The API and the storage behind its signed links, with the rules the console depends on. */
class World {
	files = new Map<string, Stored>();
	uploads = new Map<string, { at: string; type: string; parts: Map<number, Uint8Array> }>();
	apiCalls: string[] = [];
	storageCalls: string[] = [];
	refuse: { status: number; code: string; detail: string } | null = null;
	onStorage: ((request: Request) => Response | undefined) | null = null;

	put(at: string, bytes: Uint8Array | string, extra: Partial<Stored> = {}) {
		this.files.set(at, {
			bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
			type: 'text/plain',
			modified: '2026-01-02T00:00:00Z',
			...extra
		});
	}

	api = new Kofra({
		token: 'console',
		baseUrl: 'https://api.example.test',
		maxRetries: 0,
		fetch: async (input, init) => {
			const url = new URL(input as URL);
			this.apiCalls.push(`${init?.method} ${url.pathname}`);
			if (this.refuse)
				return Response.json(
					{ ...this.refuse, title: '', hint: '', request_id: '' },
					{ status: this.refuse.status }
				);
			const list = /^\/v1\/buckets\/([^/]+)\/objects$/.exec(url.pathname);
			if (list) {
				const prefix = url.searchParams.get('prefix') ?? '';
				const limit = Number(url.searchParams.get('limit'));
				const folders = url.searchParams.get('delimiter') === '/';
				const keys = [...this.files.keys()]
					.filter((k) => k.startsWith(`${list[1]}/${prefix}`))
					.map((k) => k.slice(list[1]!.length + 1))
					.sort();
				const inside = (k: string) => k.slice(prefix.length).includes('/');
				return Response.json({
					data: keys
						.filter((k) => !folders || !inside(k))
						.slice(0, limit)
						.map((key) => {
							const f = this.files.get(`${list[1]}/${key}`)!;
							return { key, size_bytes: f.bytes.length, last_modified_at: f.modified };
						}),
					prefixes: folders
						? [
								...new Set(
									keys.filter(inside).map((k) => k.slice(0, k.indexOf('/', prefix.length) + 1))
								)
							]
						: [],
					next_cursor: null
				});
			}
			const body = JSON.parse(String(init?.body)) as Record<string, string>;
			const op = url.pathname.endsWith('/presign') ? 'get' : body.op!;
			const method = { get: 'GET', put: 'PUT', multipart_part: 'PUT', multipart_abort: 'DELETE' };
			const link = new URLSearchParams({
				op,
				at: `${body.bucket}/${body.key ?? ''}`,
				upload: body.upload_id ?? '',
				part: String(body.part_number ?? '')
			});
			return Response.json({
				method: method[op as keyof typeof method] ?? 'POST',
				url: `${STORAGE}/?${link}`,
				expires_at: ''
			});
		}
	});

	outbound = {
		fetch: async (request: Request): Promise<Response> => {
			const q = new URL(request.url).searchParams;
			const op = q.get('op')!;
			const at = q.get('at')!;
			this.storageCalls.push(op);
			const answer = this.onStorage?.(request);
			if (answer) return answer;
			const body = new Uint8Array(await request.arrayBuffer());
			const file = this.files.get(at);
			const upload = this.uploads.get(q.get('upload')!);
			switch (op) {
				case 'get': {
					if (!file) return xml('<Error><Code>NoSuchKey</Code></Error>', 404);
					const etag = etagOf(file.bytes);
					const headers = {
						etag,
						'content-type': file.type,
						'last-modified': new Date(file.modified).toUTCString(),
						...file.headers
					};
					const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('range') ?? '');
					const current = [null, etag].includes(request.headers.get('if-range'));
					const { length } = file.bytes;
					if (!range || !current)
						return new Response(file.bytes.slice(), {
							headers: { ...headers, 'content-length': String(length) }
						});
					if (Number(range[1]) >= length)
						return new Response(null, {
							status: 416,
							headers: { 'content-range': `bytes */${length}` }
						});
					const part = file.bytes.slice(Number(range[1]), Number(range[2]) + 1);
					return new Response(part, {
						status: 206,
						headers: {
							...headers,
							'content-length': String(part.length),
							'content-range': `bytes ${range[1]}-${Number(range[1]) + part.length - 1}/${length}`
						}
					});
				}
				case 'put':
					expect(request.headers.get('if-none-match')).toBe('*');
					if (file) return xml('<Error><Code>PreconditionFailed</Code></Error>', 412);
					this.put(at, body, { type: request.headers.get('content-type')! });
					return new Response(null, { headers: { etag: etagOf(body) } });
				case 'multipart_create': {
					const id = `up-${this.uploads.size + 1}`;
					const type = request.headers.get('content-type')!;
					this.uploads.set(id, { at, type, parts: new Map() });
					return xml(`<R><UploadId>${id}</UploadId></R>`);
				}
				case 'multipart_part':
					if (!upload) return xml('<Error><Code>NoSuchUpload</Code></Error>', 404);
					upload.parts.set(Number(q.get('part')), body);
					return new Response(null, { headers: { etag: etagOf(body) } });
				case 'multipart_complete': {
					expect(request.headers.get('if-none-match')).toBe('*');
					if (file) return xml('<Error><Code>PreconditionFailed</Code></Error>', 412);
					const parts = [...upload!.parts].sort((a, b) => a[0] - b[0]).map((p) => p[1]);
					this.put(at, new Uint8Array(Buffer.concat(parts)), { type: upload!.type });
					this.uploads.delete(q.get('upload')!);
					return xml('<R><ETag>"whole"</ETag></R>');
				}
				case 'multipart_abort':
					this.uploads.delete(q.get('upload')!);
					return new Response(null, { status: 204 });
				case 'delete_objects': {
					const md5 = createHash('md5').update(body).digest('base64');
					expect(request.headers.get('content-md5')).toBe(md5);
					for (const [, key] of new TextDecoder().decode(body).matchAll(/<Key>(.*?)<\/Key>/g))
						this.files.delete(at + key!.replaceAll('&amp;', '&'));
					return xml('<DeleteResult></DeleteResult>');
				}
			}
			throw new Error(op);
		}
	};

	as(role: WorkspaceSummary['role'], workspace = 'ws_a') {
		return new LiveFiles(
			this.api,
			this.outbound,
			role,
			tokenKey(`${secret}:${workspace}`),
			() => NOW
		);
	}
}

const stream = (bytes: Uint8Array) => new Blob([bytes as BlobPart]).stream();
const tokenOf = (url: string) => new URL(url).searchParams.get('t');
async function refusal(p: Promise<unknown>) {
	const err = await p.then(
		() => null,
		(e: unknown) => e
	);
	expect(err).toBeInstanceOf(FileError);
	return err as FileError;
}
async function upload(files: LiveFiles, bucket: string, key: string, bytes: Uint8Array) {
	const t = await files.startUpload(bucket, key, bytes.length, 'image/png', ORIGIN);
	if (t.method === 'PUT') {
		const g = await files.uploadGrant(bucket, tokenOf(t.url), 'put');
		return files.putObject(g, stream(bytes), bytes.length);
	}
	const g = await files.uploadGrant(bucket, t.token, 'multipart');
	const parts = [];
	for (let n = 1; n <= t.part_count; n++) {
		const part = bytes.slice((n - 1) * t.part_size, n * t.part_size);
		parts.push({ part: n, etag: (await files.putPart(g, n, stream(part), part.length)).etag });
	}
	return files.complete(g, parts);
}
/** A copy as its page asks for it; a move is confirmed first. */
async function request(
	files: LiveFiles,
	[bucket, key]: [string, string],
	[toBucket, toKey]: [string, string],
	move: boolean
) {
	const at = { key, toBucket, toKey };
	if (!move)
		return {
			...at,
			etag: (await files.details(bucket, key)).etag,
			moveToken: null as string | null
		};
	const { file, token } = await files.confirmMove(bucket, at);
	return { ...at, etag: file.etag, moveToken: token as string | null };
}
async function copy(
	files: LiveFiles,
	from: [bucket: string, key: string],
	to: [bucket: string, key: string],
	move: boolean,
	between?: () => void
) {
	const t = await files.startCopy(from[0], await request(files, from, to, move), ORIGIN);
	between?.();
	if (t.method === 'PUT') {
		const g = await files.uploadGrant(to[0], tokenOf(t.url), 'put');
		await files.copyPart(g, null);
		return files.finishMove(g);
	}
	const g = await files.uploadGrant(to[0], t.token, 'multipart');
	const parts = [];
	for (let n = 1; n <= t.part_count; n++)
		parts.push({ part: n, etag: (await files.copyPart(g, n)).etag });
	await files.complete(g, parts);
	return files.finishMove(g);
}

const big = () => {
	const bytes = new Uint8Array(PART_SIZE + 5).fill(7);
	bytes.set([1, 2, 3, 4, 5], PART_SIZE);
	return bytes;
};

it.each([
	['small', 'photos/é & ü/a.png', new Uint8Array([0, 255, 1, 254])],
	['empty', 'empty.bin', new Uint8Array()],
	['multipart', 'deep/er/big.bin', big()]
])('stores a %s upload and downloads the same bytes', async (_name, key, bytes) => {
	const world = new World();
	const files = world.as('member');
	await upload(files, 'one', key, bytes);
	expect(world.files.get(`one/${key}`)?.type).toBe('image/png');
	expect(world.uploads.size).toBe(0);

	const back = await files.download('one', key, new Headers({ cookie: 'never-passed-on' }));
	expect(Buffer.compare(Buffer.from(await back.arrayBuffer()), bytes)).toBe(0);
	expect(await files.details('one', key)).toMatchObject({
		size: bytes.length,
		type: 'image/png',
		etag: etagOf(bytes)
	});
});

it('never replaces a file, not even one that appears during the upload', async () => {
	const world = new World();
	const files = world.as('owner');
	world.put('one/a.txt', 'first');
	expect((await refusal(files.startUpload('one', 'a.txt', 1, '', ORIGIN))).status).toBe(409);
	// A longer name that starts the same is another file.
	expect(await files.startUpload('one', 'a.tx', 1, '', ORIGIN)).toMatchObject({ method: 'PUT' });

	const t = await files.startUpload('one', 'b.txt', 1, '', ORIGIN);
	world.put('one/b.txt', 'theirs');
	const g = await files.uploadGrant('one', tokenOf((t as { url: string }).url), 'put');
	expect((await refusal(files.putObject(g, stream(new Uint8Array(1)), 1))).status).toBe(409);
	expect(new TextDecoder().decode(world.files.get('one/b.txt')!.bytes)).toBe('theirs');
});

it.each(['viewer', 'billing'] as const)(
	'refuses every change by a %s before any request',
	async (role) => {
		const world = new World();
		world.put('one/a.txt', 'kept');
		const files = world.as(role);
		expect(await files.access()).toBe('read');
		const change = { key: 'a.txt', etag: '"x"', toBucket: 'one', toKey: 'b.txt', moveToken: 't' };
		for (const step of [
			() => files.startUpload('one', 'b.txt', 1, '', ORIGIN),
			() => files.startCopy('one', change, ORIGIN),
			() => files.confirmMove('one', change),
			() => files.confirmDelete('one', ['a.txt'])
		])
			expect((await refusal(step())).status).toBe(403);
		expect(world.apiCalls).toEqual([]);
	}
);

it('does not accept an upload link of another workspace or bucket', async () => {
	const world = new World();
	const t = await world.as('owner', 'ws_a').startUpload('one', 'a.txt', 1, '', ORIGIN);
	const token = tokenOf((t as { url: string }).url);
	const inB = world.as('owner', 'ws_b').uploadGrant('one', token, 'put');
	expect((await refusal(inB)).status).toBe(403);
	const inTwo = world.as('owner', 'ws_a').uploadGrant('two', token, 'put');
	expect((await refusal(inTwo)).status).toBe(403);
});

it("keeps the API's own reason when it refuses", async () => {
	const world = new World();
	world.refuse = { status: 403, code: 'account_read_only', detail: 'Read-only for now.' };
	const err = await refusal(world.as('owner').startUpload('one', 'a.txt', 1, '', ORIGIN));
	expect(err).toMatchObject({ status: 403, message: 'Read-only for now.' });
});

it('deletes the confirmed files in one request and keeps one that changed', async () => {
	const world = new World();
	for (const key of ['in/a & b.txt', 'in/c.txt', 'in/d.txt', 'in/e.txt', 'out.txt'])
		world.put(`one/${key}`, key);
	const files = world.as('member');
	const at = { prefix: 'in/' };
	const chosen = ['in/a & b.txt', 'in/c.txt', 'in/gone.txt', 'out.txt'];
	const { items, missing, token } = await files.confirmDelete('one', chosen, at);
	expect(items.map((i) => i.key)).toEqual(['in/a & b.txt', 'in/c.txt', 'out.txt']);
	expect(missing).toEqual(['in/gone.txt']);

	const swapped = items.map((i) => (i.key === 'out.txt' ? { ...i, key: 'in/d.txt' } : i));
	expect((await refusal(files.deleteFiles('one', swapped, token, at))).status).toBe(403);

	world.put('one/in/c.txt', 'changed since');
	expect(await files.deleteFiles('one', items, token, at)).toEqual({
		deleted: ['in/a & b.txt', 'out.txt'],
		skipped: ['in/c.txt'],
		failed: []
	});
	expect([...world.files.keys()].sort()).toEqual(['one/in/c.txt', 'one/in/d.txt', 'one/in/e.txt']);
	expect(world.storageCalls).toEqual(['delete_objects']);
});

it('reports a delete that ends in an error inside a 200 answer', async () => {
	const world = new World();
	world.put('one/a.txt', 'a');
	const files = world.as('owner');
	const { items, token } = await files.confirmDelete('one', ['a.txt']);
	world.onStorage = () => xml('<Error><Code>InternalError</Code></Error>');
	expect((await refusal(files.deleteFiles('one', items, token))).status).toBe(502);
});

it.each([
	['small', new TextEncoder().encode('hello')],
	['empty', new Uint8Array()],
	['multipart', big()]
])('copies and then moves a %s file between buckets', async (_name, bytes) => {
	const world = new World();
	world.put('one/a/b.bin', bytes, { type: 'application/zip' });
	const files = world.as('member');
	expect(await copy(files, ['one', 'a/b.bin'], ['two', 'c/d.bin'], false)).toBe(false);
	expect(await copy(files, ['one', 'a/b.bin'], ['one', 'a/renamed.bin'], true)).toBe(true);
	expect([...world.files.keys()].sort()).toEqual(['one/a/renamed.bin', 'two/c/d.bin']);
	for (const f of world.files.values()) {
		expect(Buffer.compare(f.bytes, bytes)).toBe(0);
		expect(f.type).toBe('application/zip');
	}
});

it.each([true, false])('repeats a small copy whose answer was lost (move: %s)', async (move) => {
	const world = new World();
	world.put('one/a.txt', 'same', { type: 'text/plain; charset=utf-8' });
	const files = world.as('owner');
	const asked = await request(files, ['one', 'a.txt'], ['one', 'b.txt'], move);
	const t = await files.startCopy('one', asked, ORIGIN);
	const g = await files.uploadGrant('one', tokenOf((t as { url: string }).url), 'put');
	expect(await files.copyWhole(g)).toBe(move);
	expect(await files.copyWhole(g)).toBe(move);
	expect(world.files.has('one/a.txt')).toBe(!move);
	expect(world.files.get('one/b.txt')!.type).toBe('text/plain; charset=utf-8');
	// Someone else's file at the destination is no result of this copy.
	world.put('one/b.txt', 'else');
	expect((await refusal(files.copyWhole(g))).status).toBe(move ? 404 : 409);
	expect(world.files.has('one/a.txt')).toBe(!move);
});

it.each([{ type: 'text/html' }, { headers: { 'content-encoding': 'gzip' } }])(
	'does not take a file someone else stored for its own copy: %j',
	async (stored) => {
		const world = new World();
		world.put('one/a.txt', 'same');
		const files = world.as('owner');
		const asked = await request(files, ['one', 'a.txt'], ['one', 'b.txt'], true);
		const t = await files.startCopy('one', asked, ORIGIN);
		const g = await files.uploadGrant('one', tokenOf((t as { url: string }).url), 'put');
		world.put('one/b.txt', 'same', stored);
		expect((await refusal(files.copyWhole(g))).status).toBe(409);
		expect(world.files.has('one/a.txt')).toBe(true);
	}
);

it('moves only what its confirmation page showed', async () => {
	const world = new World();
	const headers = { 'x-amz-meta-owner': 'x' };
	world.put('one/a.txt', 'a', { headers });
	world.put('one/other.txt', 'a', { headers });
	const files = world.as('owner');
	const asked = await request(files, ['one', 'a.txt'], ['two', 'b.txt'], true);
	const start = (bucket: string, change: object, as = files) =>
		refusal(as.startCopy(bucket, { ...asked, ...change }, ORIGIN));
	const del = await files.confirmDelete('one', ['a.txt']);
	for (const change of [
		{ moveToken: '' },
		{ moveToken: del.token },
		{ toKey: 'c.txt' },
		{ toBucket: 'three' },
		{ key: 'other.txt' }
	])
		expect((await start('one', change)).status).toBe(403);
	expect((await start('one', {}, world.as('owner', 'ws_b'))).status).toBe(403);
	expect((await start('one', {}, world.as('viewer'))).status).toBe(403);
	// The same bytes, stored again with a header the page did not name.
	world.put('one/a.txt', 'a', { headers: { ...headers, 'cache-control': 'max-age=60' } });
	expect((await start('one', {})).status).toBe(403);
	expect(world.storageCalls.filter((op) => op !== 'get')).toEqual([]);
	expect([...world.files.keys()]).toEqual(['one/a.txt', 'one/other.txt']);
});

it.each([
	['a taken name', 'two', 'taken.txt', 409],
	['the same place', 'one', 'a.txt', 400],
	['a name that is not allowed', 'two', '../b', 400],
	['no bucket name', 'Two', 'b.txt', 404]
])('confirms no move to %s', async (_, toBucket, toKey, status) => {
	const world = new World();
	world.put('one/a.txt', 'a');
	world.put('two/taken.txt', 'b');
	const err = await refusal(
		world.as('owner').confirmMove('one', { key: 'a.txt', toBucket, toKey })
	);
	expect(err.status).toBe(status);
});

it('does not mix versions when the source changes during a copy', async () => {
	const world = new World();
	world.put('one/a.txt', 'before');
	const files = world.as('owner');
	const change = () => world.put('one/a.txt', 'after!');
	const err = await refusal(copy(files, ['one', 'a.txt'], ['one', 'b.txt'], true, change));
	expect(err.status).toBe(409);
	expect([...world.files.keys()]).toEqual(['one/a.txt']);
});

it('keeps the original of a move when it changed after the copy was stored', async () => {
	const world = new World();
	world.put('one/a.txt', 'before');
	const files = world.as('owner');
	const asked = await request(files, ['one', 'a.txt'], ['one', 'b.txt'], true);
	const t = await files.startCopy('one', asked, ORIGIN);
	const g = await files.uploadGrant('one', tokenOf((t as { url: string }).url), 'put');
	await files.copyPart(g, null);
	world.put('one/a.txt', 'after!');
	expect(await files.finishMove(g)).toBe(false);
	expect(world.files.has('one/a.txt')).toBe(true);
});

it('names what a copy would lose, and refuses one that would change the content', async () => {
	const world = new World();
	const files = world.as('owner');
	world.put('one/a.txt', 'a', {
		headers: {
			'x-amz-meta-owner': 'x',
			'cache-control': 'max-age=60, no-transform',
			server: 'storage'
		}
	});
	expect((await files.details('one', 'a.txt')).unkept).toEqual([
		'cache-control',
		'x-amz-meta-owner'
	]);
	world.put('one/plain.txt', 'p', { headers: { 'cache-control': 'no-transform' } });
	expect((await files.details('one', 'plain.txt')).unkept).toEqual([]);
	world.put('one/z.txt', 'z', { headers: { 'content-encoding': 'br' } });
	const err = await refusal(copy(files, ['one', 'z.txt'], ['one', 'y.txt'], true));
	expect(err.status).toBe(422);
	expect(world.files.has('one/z.txt')).toBe(true);
});

it('drops the stored parts of a stopped upload', async () => {
	const world = new World();
	const files = world.as('member');
	const t = await files.startUpload('one', 'big.bin', PART_SIZE + 5, '', ORIGIN);
	const token = (t as { token: string }).token;
	await files.abort(await files.uploadGrant('one', token, 'multipart', { expired: true }));
	expect(world.uploads.size).toBe(0);
});
