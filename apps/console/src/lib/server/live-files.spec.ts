import { createHash } from 'node:crypto';
import { Kofra } from '@kofra/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteVersions, GENERATION_HEADER, Generations } from '../../../e2e/fake-storage.js';
import { POST as startRoute } from '../../routes/(app)/buckets/[bucket]/upload/+server.js';
import { POST as completeRoute } from '../../routes/(app)/buckets/[bucket]/upload/complete/+server.js';
import type { WorkspaceSummary } from './account/types.js';
import { FileError, type MultipartTarget } from './files.js';
import { LiveFiles } from './live-files.js';
import { PART_SIZE } from './stored-files.js';
import { seal, tokenKey } from './tokens.js';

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
	completed = new Map<string, { at: string; file: Stored }>();
	generations = new Generations();
	/** What storage before version ids does not do: name the version it reads, or delete by one. */
	names = true;
	takes = true;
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
						...(file.type && { 'content-type': file.type }),
						'last-modified': new Date(file.modified).toUTCString(),
						...(this.names && { [GENERATION_HEADER]: this.generations.of(file) }),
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
					this.put(at, body, { type: request.headers.get('content-type') ?? '' });
					return new Response(null, { headers: { etag: etagOf(body) } });
				case 'multipart_create': {
					const id = `up-${this.uploads.size + this.completed.size + 1}`;
					const type = request.headers.get('content-type') ?? '';
					this.uploads.set(id, { at, type, parts: new Map() });
					return xml(`<R><UploadId>${id}</UploadId></R>`);
				}
				case 'multipart_part':
					if (!upload) return xml('<Error><Code>NoSuchUpload</Code></Error>', 404);
					upload.parts.set(Number(q.get('part')), body);
					return new Response(null, { headers: { etag: etagOf(body) } });
				case 'multipart_complete': {
					expect(request.headers.get('if-none-match')).toBe('*');
					const whole = xml('<R><ETag>"whole"</ETag></R>');
					// Sent again after it succeeded: the first result, whatever the place holds by now.
					if (this.completed.get(q.get('upload')!)?.at === at) return whole;
					if (file) return xml('<Error><Code>PreconditionFailed</Code></Error>', 412);
					if (!upload) return xml('<Error><Code>NoSuchUpload</Code></Error>', 404);
					const parts = [...upload.parts].sort((a, b) => a[0] - b[0]).map((p) => p[1]);
					this.put(at, new Uint8Array(Buffer.concat(parts)), { type: upload.type });
					this.completed.set(q.get('upload')!, { at, file: this.files.get(at)! });
					this.uploads.delete(q.get('upload')!);
					return whole;
				}
				case 'multipart_abort':
					this.uploads.delete(q.get('upload')!);
					return new Response(null, { status: 204 });
				case 'delete_objects': {
					const md5 = createHash('md5').update(body).digest('base64');
					expect(request.headers.get('content-md5')).toBe(md5);
					const asked = new TextDecoder().decode(body);
					// Older storage finds the parts of `WhileCopied` too deep, and `Generation` unknown.
					if (!this.takes) {
						const code = asked.includes('<WhileCopied>') ? 'MalformedXML' : 'InvalidRequest';
						return xml(`<Error><Code>${code}</Code></Error>`, 400);
					}
					return deleteVersions(asked, at.slice(0, -1), {
						generations: this.generations,
						at: (bucket, key) => this.files.get(`${bucket}/${key}`),
						copied: (id, bucket, key) => {
							const done = this.completed.get(id);
							return done?.at === `${bucket}/${key}` ? done.file : undefined;
						},
						remove: (bucket, key) => this.files.delete(`${bucket}/${key}`)
					});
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
/** The last step of a multipart transfer as the page sends it, and sends it again. */
async function answerOf(files: LiveFiles, bucket: string, body: object) {
	const request = new Request(`${ORIGIN}/buckets/${bucket}/upload/complete`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	const event = { locals: { files }, params: { bucket }, request };
	const res = await completeRoute(event as unknown as Parameters<typeof completeRoute>[0]);
	const { move, code, message } = (await res.json()) as Record<string, unknown>;
	return { status: res.status, move, code, message };
}
async function complete(files: LiveFiles, bucket: string, token: string, parts: object[]) {
	const { status, move } = await answerOf(files, bucket, { token, parts });
	return status === 200 ? move : status;
}
type Place = [bucket: string, key: string];
/** A confirmed move with every byte stored, right before its last step. */
async function moving(
	files: LiveFiles,
	from: Place = ['one', 'a.txt'],
	to: Place = ['two', 'moved.txt']
) {
	const t = await files.startCopy(from[0], await request(files, from, to, true), ORIGIN);
	const { token, part_count } = t as MultipartTarget;
	const g = await files.uploadGrant(to[0], token, 'copy');
	const parts: object[] = [];
	for (let n = 1; n <= part_count; n++)
		parts.push({ part: n, etag: (await files.copyPart(g, n)).etag });
	return { token, finish: () => complete(files, to[0], token, parts) };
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
async function copy(files: LiveFiles, from: Place, to: Place) {
	const t = await files.startCopy(from[0], await request(files, from, to, false), ORIGIN);
	if (t.method === 'PUT')
		return files.copyWhole(await files.uploadGrant(to[0], tokenOf(t.url), 'copy'));
	const g = await files.uploadGrant(to[0], t.token, 'copy');
	const parts = [];
	for (let n = 1; n <= t.part_count; n++)
		parts.push({ part: n, etag: (await files.copyPart(g, n)).etag });
	expect(await complete(files, to[0], t.token, parts)).toBe(null);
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
	expect((await refusal(files.deleteFiles('one', swapped, token))).status).toBe(403);

	// Stored again with the same bytes: only its headers are new.
	const headers = { 'cache-control': 'max-age=60' };
	world.put('one/in/c.txt', 'in/c.txt', { headers });
	world.storageCalls = [];
	expect(await files.deleteFiles('one', items, token)).toEqual({
		deleted: ['in/a & b.txt', 'out.txt'],
		skipped: ['in/c.txt'],
		unconfirmed: []
	});
	expect([...world.files.keys()].sort()).toEqual(['one/in/c.txt', 'one/in/d.txt', 'one/in/e.txt']);
	expect(world.storageCalls).toEqual(['delete_objects']);
	// Sent again, as after a lost answer: nothing more is deleted, also not a file that came back.
	world.put('one/out.txt', 'out.txt');
	expect(await files.deleteFiles('one', items, token)).toEqual({
		deleted: [],
		skipped: ['in/a & b.txt', 'in/c.txt', 'out.txt'],
		unconfirmed: []
	});
	expect(world.files.get('one/in/c.txt')!.headers).toEqual(headers);
	expect(world.files.has('one/out.txt')).toBe(true);
});

it('confirms ten files, all empty, within the platform limit of 32 calls', async () => {
	const world = new World();
	const keys = Array.from({ length: 10 }, (_, i) => `in/${i}.txt`);
	for (const key of keys) world.put(`one/${key}`, '');
	const files = world.as('owner');
	const { items } = await files.confirmDelete('one', keys, { prefix: 'in/' });
	expect(new Set(items.map((i) => i.generation)).size).toBe(10);
	expect(world.apiCalls.length + world.storageCalls.length).toBe(21);
	expect((await refusal(files.confirmDelete('one', [...keys, 'x']))).status).toBe(400);
});

const lost = () => {
	throw new TypeError('Network connection lost.');
};
const notDeleted = (code: string) =>
	xml(`<DeleteResult><Error><Key>a.txt</Key><Code>${code}</Code></Error></DeleteResult>`);
const unclear: [string, () => Response][] = [
	['its answer is lost', lost],
	['it answers 500', () => xml('<Error><Code>InternalError</Code></Error>', 500)],
	['it answers 503', () => xml('<Error><Code>SlowDown</Code></Error>', 503)],
	['a 200 ends in an error', () => xml('<Error><Code>InternalError</Code></Error>')],
	['the file fails with InternalError', () => notDeleted('InternalError')],
	['the file fails with ServiceUnavailable', () => notDeleted('ServiceUnavailable')],
	['the file fails with a code it does not know', () => notDeleted('constructor')],
	['the file is not in the answer', () => xml('<DeleteResult></DeleteResult>')]
];
it.each(unclear)('does not say what a delete did when %s', async (_, answer) => {
	const world = new World();
	world.put('one/a.txt', 'a');
	const files = world.as('owner');
	const { items, token } = await files.confirmDelete('one', ['a.txt']);
	const { finish } = await moving(files);
	world.storageCalls = [];
	world.onStorage = (request) => (request.url.includes('op=delete_objects') ? answer() : undefined);
	expect(await files.deleteFiles('one', items, token)).toEqual({
		deleted: [],
		skipped: [],
		unconfirmed: ['a.txt']
	});
	expect(await finish()).toBe('unconfirmed');
	expect(world.storageCalls).toEqual(['delete_objects', 'multipart_complete', 'delete_objects']);
});

const SIZES: [string, Uint8Array][] = [
	['small', new TextEncoder().encode('hello')],
	['empty', new Uint8Array()],
	['multipart', big()]
];

it.each(SIZES)('copies a %s file, also on storage without version ids', async (_, bytes) => {
	const world = new World();
	world.names = world.takes = false;
	world.put('one/a/b.bin', bytes, { type: 'application/zip' });
	await copy(world.as('member'), ['one', 'a/b.bin'], ['two', 'c/d.bin']);
	expect([...world.files.keys()].sort()).toEqual(['one/a/b.bin', 'two/c/d.bin']);
	const stored = world.files.get('two/c/d.bin')!;
	expect(Buffer.compare(stored.bytes, bytes)).toBe(0);
	expect(stored.type).toBe('application/zip');
	expect(world.storageCalls).not.toContain('delete_objects');
});

describe.each(
	SIZES.flatMap(([size, bytes]) => [
		{ size, bytes, how: 'renamed', to: ['one', 'b & c/a.bin'] as Place },
		{ size, bytes, how: 'moved to another bucket', to: ['two', 'a.bin'] as Place }
	])
)('a $size file $how', ({ bytes, to }) => {
	const from: Place = ['one', 'in/a.bin'];
	const source = from.join('/');
	const target = to.join('/');
	const headers = { 'x-amz-meta-owner': 'x' };
	const put = (world: World, at: string, extra = {}) => world.put(at, bytes, extra);
	async function start() {
		const world = new World();
		put(world, source, { type: 'application/zip' });
		const move = await moving(world.as('member'), from, to);
		return { world, ...move };
	}
	/** Something happens after the copy is complete, just before the original is deleted. */
	const beforeDelete = (world: World, change: () => void) =>
		(world.onStorage = (request) => {
			if (request.url.includes('op=delete_objects')) change();
			return undefined;
		});

	it('takes the original with it, once', async () => {
		const { world, finish } = await start();
		expect(await finish()).toBe('moved');
		expect([...world.files.keys()]).toEqual([target]);
		const stored = world.files.get(target)!;
		expect(Buffer.compare(stored.bytes, bytes)).toBe(0);
		expect(stored.type).toBe('application/zip');
		// The answer was lost, so the page asks again.
		expect(await finish()).toBe('moved');
		expect(world.files.get(target)).toBe(stored);
	});

	it.each(['deleted', 'replaced by the same bytes'])(
		'keeps the original when the copy is %s first',
		async (what) => {
			const { world, finish } = await start();
			beforeDelete(world, () =>
				what === 'deleted' ? world.files.delete(target) : put(world, target)
			);
			expect(await finish()).toBe('copy-gone');
			expect(world.files.has(source)).toBe(true);
		}
	);

	it('keeps an original with new headers', async () => {
		const { world, finish } = await start();
		beforeDelete(world, () => put(world, source, { type: 'application/zip', headers }));
		expect(await finish()).toBe('kept');
		expect(world.files.get(source)!.headers).toEqual(headers);
		expect(world.files.has(target)).toBe(true);
	});

	it('leaves a file stored at the old name since, when the answer was lost', async () => {
		const { world, finish } = await start();
		await finish();
		put(world, source, { type: 'application/zip' });
		const theirs = world.files.get(source);
		expect(await finish()).toBe('kept');
		world.files.delete(target);
		expect(await finish()).toBe('copy-gone');
		expect(world.files.get(source)).toBe(theirs);
	});

	it('claims no move once the copy is gone as well', async () => {
		const { world, finish } = await start();
		await finish();
		world.files.delete(target);
		expect(await finish()).toBe('copy-gone');
	});
});

describe.each([
	['with a quoted parameter', 'multipart/related; type="text/html"; start="<a@b.c>"; boundary=x'],
	['that is no media type', 'sample'],
	['longer than most', `application/${'x'.repeat(200)}`],
	['that is missing', '']
])('a content type %s', (_, type) => {
	it.each(SIZES)('stays the same in a copy and a move of a %s file', async (_size, bytes) => {
		const world = new World();
		const files = world.as('owner');
		world.put('one/a', bytes, { type });
		await copy(files, ['one', 'a'], ['one', 'copy']);
		await (await moving(files, ['one', 'a'], ['two', 'moved'])).finish();
		expect([...world.files].map(([at, f]) => [at, f.type])).toEqual([
			['one/copy', type],
			['two/moved', type]
		]);
	});
});

it('refuses a content type that storage cannot keep, and stores nothing', async () => {
	const world = new World();
	const files = world.as('owner');
	for (const type of ['text/\u00e9', 'a\nb', 'x'.repeat(1025)])
		expect((await refusal(files.startUpload('one', 'a', 1, type, ORIGIN))).status).toBe(400);
	expect(world.storageCalls).toEqual([]);
});

it('repeats a small copy whose answer was lost', async () => {
	const world = new World();
	world.put('one/a.txt', 'same', { type: 'text/plain; charset=utf-8' });
	const files = world.as('owner');
	const asked = await request(files, ['one', 'a.txt'], ['one', 'b.txt'], false);
	const t = await files.startCopy('one', asked, ORIGIN);
	const g = await files.uploadGrant('one', tokenOf((t as { url: string }).url), 'copy');
	await files.copyWhole(g);
	await files.copyWhole(g);
	expect(world.files.get('one/b.txt')!.type).toBe('text/plain; charset=utf-8');
	// Someone else's file at the destination is no result of this copy.
	for (const [text, stored] of [
		['else', {}],
		['same', { type: 'text/html' }],
		['same', { type: g.t, headers: { 'content-encoding': 'gzip' } }]
	] as const) {
		world.put('one/b.txt', text, stored);
		expect((await refusal(files.copyWhole(g))).status).toBe(409);
	}
	expect(world.files.has('one/a.txt')).toBe(true);
});

it('stops a copy or move when the original changes between two parts', async () => {
	const world = new World();
	const files = world.as('owner');
	for (const move of [false, true]) {
		world.put('one/a.bin', big());
		const asked = await request(files, ['one', 'a.bin'], ['two', 'b.bin'], move);
		const t = (await files.startCopy('one', asked, ORIGIN)) as MultipartTarget;
		const g = await files.uploadGrant('two', t.token, 'copy');
		await files.copyPart(g, 1);
		// A move also sees that only the headers are new.
		const bytes = big();
		if (!move) bytes[0] = 0;
		world.put('one/a.bin', bytes, { headers: { 'x-amz-meta-owner': 'x' } });
		expect((await refusal(files.copyPart(g, 2))).status).toBe(409);
	}
	expect([...world.files.keys()]).toEqual(['one/a.bin']);
});

describe('storage that is older than version ids', () => {
	it('shows no confirmation of a delete or move', async () => {
		const world = new World();
		world.put('one/a.txt', 'a');
		world.put('one/b.txt', 'b');
		const files = world.as('owner');
		const move = await request(files, ['one', 'a.txt'], ['two', 'b.txt'], true);
		world.names = false;
		for (const step of [
			files.confirmDelete('one', ['a.txt', 'b.txt']),
			files.confirmMove('one', move),
			files.startCopy('one', move, ORIGIN)
		])
			expect((await refusal(step)).status).toBe(501);
		expect(world.storageCalls.filter((op) => op !== 'get')).toEqual([]);
	});

	it('gets no file deleted that another endpoint had named', async () => {
		const world = new World();
		world.put('one/a.txt', 'a');
		const files = world.as('owner');
		const { items, token } = await files.confirmDelete('one', ['a.txt']);
		const { finish } = await moving(files);
		world.takes = false;
		const err = await refusal(files.deleteFiles('one', items, token));
		expect(err).toMatchObject({
			status: 501,
			message: expect.stringContaining('nothing was deleted')
		});
		expect(await finish()).toBe('unconfirmed');
		expect(world.files.has('one/a.txt')).toBe(true);
		world.takes = true;
		expect(await finish()).toBe('moved');
		// Asked again, the older endpoint cannot tell that the original is gone.
		world.takes = false;
		expect(await finish()).toBe('unconfirmed');
	});

	it('stops a move when one part comes from it', async () => {
		const world = new World();
		world.put('one/a.bin', big());
		const files = world.as('owner');
		const asked = await request(files, ['one', 'a.bin'], ['two', 'b.bin'], true);
		const t = (await files.startCopy('one', asked, ORIGIN)) as MultipartTarget;
		const g = await files.uploadGrant('two', t.token, 'copy');
		await files.copyPart(g, 1);
		world.names = false;
		expect((await refusal(files.copyPart(g, 2))).status).toBe(501);
	});
});

it.each(['', '*', 'g 1', 'g_1, g_2', '<Key>'])(
	'takes %j for no version of a file',
	async (generation) => {
		const world = new World();
		world.put('one/a.txt', 'a', { headers: { [GENERATION_HEADER]: generation } });
		const files = world.as('owner');
		expect((await refusal(files.confirmDelete('one', ['a.txt']))).status).toBe(501);
		const move = { key: 'a.txt', toBucket: 'two', toKey: 'b.txt' };
		expect((await refusal(files.confirmMove('one', move))).status).toBe(501);
	}
);

it('keeps an empty original where storage takes no empty part', async () => {
	const world = new World();
	world.put('one/a.txt', '');
	world.onStorage = (request) =>
		request.url.includes('op=multipart_part')
			? xml('<Error><Code>InvalidArgument</Code></Error>', 400)
			: undefined;
	expect((await refusal(moving(world.as('owner')))).status).toBe(400);
	expect([...world.files.keys()]).toEqual(['one/a.txt']);
});

it('takes no bytes of the caller for a copy or move', async () => {
	const world = new World();
	world.put('one/a.txt', 'a');
	const files = world.as('owner');
	const { token } = await moving(files);
	const asked = await request(files, ['one', 'a.txt'], ['two', 'b.txt'], false);
	const t = (await files.startCopy('one', asked, ORIGIN)) as { url: string };
	const g = await files.uploadGrant('two', token, 'multipart').catch(() => null);
	expect(g).toBeNull();
	// The copy of a move belongs to its upload; stored on its own it would vouch for nothing.
	const stray = await files.uploadGrant('two', token, 'copy');
	world.files.delete('two/b.txt');
	expect((await refusal(files.copyWhole(stray))).status).toBe(400);
	expect(world.files.has('two/b.txt')).toBe(false);
	expect((await refusal(files.uploadGrant('two', tokenOf(t.url), 'put'))).status).toBe(403);
});

describe('links and confirmations made before version ids', () => {
	const key = tokenKey(`${secret}:ws_a`);
	const later = NOW / 1000 + 600;
	const from = { b: 'one', k: 'a.txt', e: etagOf(new Uint8Array([97])), move: true };

	it('never delete the original of a move', async () => {
		const world = new World();
		world.put('one/a.txt', 'a');
		world.uploads.set('up-old', {
			at: 'two/b.txt',
			type: 'text/plain',
			parts: new Map([[1, new Uint8Array([97])]])
		});
		const files = world.as('owner');
		const grant = { b: 'two', k: 'b.txt', s: 1, t: 'text/plain', from };
		const whole = await seal(await key, 'put', later, grant);
		expect((await refusal(files.uploadGrant('two', whole, 'copy'))).status).toBe(403);
		const parts = await seal(await key, 'multipart', later, { ...grant, u: 'up-old' });
		expect((await refusal(files.uploadGrant('two', parts, 'copy'))).status).toBe(403);
		expect(await complete(files, 'two', parts, [{ part: 1, etag: '"e"' }])).not.toBe('moved');
		expect(world.files.has('one/a.txt')).toBe(true);
		expect(world.storageCalls).not.toContain('delete_objects');
	});

	it('delete no file', async () => {
		const world = new World();
		world.put('one/a.txt', 'a');
		const canonical = JSON.stringify(['one', [['a.txt', from.e]]]);
		const h = createHash('sha256').update(canonical).digest('hex');
		const token = await seal(await key, 'delete', later, { h });
		const item = { key: 'a.txt', size: 1, modified: '', etag: from.e, generation: from.e };
		const files = world.as('owner');
		expect((await refusal(files.deleteFiles('one', [item], token))).status).toBe(403);
		expect(world.storageCalls).toEqual([]);
	});
});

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
	world.put('one/a.txt', 'a', { headers });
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

describe('the last step of an upload, sent again after its answer was lost', () => {
	/** An upload that storage finished, while nobody heard of it. */
	async function lost(world: World, copied = false) {
		const files = world.as('owner');
		world.put('one/src.bin', big());
		const t = (await (copied
			? files.startCopy(
					'one',
					await request(files, ['one', 'src.bin'], ['two', 'a.bin'], false),
					ORIGIN
				)
			: files.startUpload('two', 'a.bin', big().length, '', ORIGIN))) as MultipartTarget;
		const g = await files.uploadGrant('two', t.token, ['multipart', 'copy']);
		const parts: object[] = [];
		for (const n of [1, 2]) {
			const part = big().slice((n - 1) * PART_SIZE, n * PART_SIZE);
			const stored = copied ? files.copyPart(g, n) : files.putPart(g, n, stream(part), part.length);
			parts.push({ part: n, etag: (await stored).etag });
		}
		const body = { token: t.token, parts };
		expect((await answerOf(files, 'two', body)).status).toBe(200);
		return () => answerOf(files, 'two', { ...body, again: true });
	}
	const all = (world: World) => [...world.files].map(([at, f]) => [at, world.generations.of(f)]);

	it.each([false, true])('is a success while its own file is there (copy: %s)', async (copied) => {
		const world = new World();
		const again = await lost(world, copied);
		const before = all(world);
		for (let i = 0; i < 2; i++) expect(await again()).toMatchObject({ status: 200, move: null });
		// Asking deletes and stores nothing.
		expect(all(world)).toEqual(before);
	});

	it.each([
		['replaced', (world: World) => world.put('two/a.bin', 'other')],
		['replaced by the same bytes', (world: World) => world.put('two/a.bin', big())],
		['deleted', (world: World) => void world.files.delete('two/a.bin')]
	])('is no success once that file was %s', async (_, change) => {
		for (const copied of [false, true]) {
			const world = new World();
			const again = await lost(world, copied);
			change(world);
			const before = all(world);
			expect(await again()).toMatchObject({ status: 409, move: undefined, code: 'replaced' });
			expect(all(world)).toEqual(before);
		}
	});

	it('claims nothing about the file once storage was rebuilt and forgot the upload', async () => {
		const world = new World();
		const again = await lost(world);
		const before = all(world);
		world.onStorage = (r) => {
			if (r.url.includes('op=delete_objects')) world.completed.clear();
			return undefined;
		};
		expect(await again()).toEqual({
			status: 409,
			move: undefined,
			code: 'replaced',
			message:
				"Storage cannot confirm that this upload's file is at this name now. It may be there, or it may have been replaced or deleted."
		});
		// Its bytes and its version are what they were.
		expect(all(world)).toEqual(before);
	});

	it('asks about this very upload, with the zero version of a new random key', async () => {
		const world = new World();
		await upload(world.as('owner'), 'two', 'before.bin', big());
		const again = await lost(world);
		await upload(world.as('owner'), 'two', 'after.bin', big());
		const [id] = [...world.completed].find(([, done]) => done.at === 'two/a.bin')!;
		const sent: { at: string | null; body: Promise<string> }[] = [];
		world.onStorage = (r) => {
			const q = new URL(r.url).searchParams;
			if (q.get('op') === 'delete_objects') sent.push({ at: q.get('at'), body: r.clone().text() });
			return undefined;
		};
		for (let i = 0; i < 2; i++) expect((await again()).status).toBe(200);
		expect(sent.map((s) => s.at)).toEqual(['two/', 'two/']);
		const keys = (await Promise.all(sent.map((s) => s.body))).map((body) => {
			const key = /<Key>(.*?)<\/Key>/.exec(body)![1]!;
			expect(body).toBe(
				`<Delete><Quiet>false</Quiet><Object><Key>${key}</Key><Generation>g_00000000000000000000000000000</Generation><WhileCopied><Bucket>two</Bucket><Key>a.bin</Key><UploadId>${id}</UploadId></WhileCopied></Object></Delete>`
			);
			expect(key).toMatch(
				/^upload-check-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
			);
			return key;
		});
		expect(new Set(keys).size).toBe(2);
	});

	it.each([
		['gives no answer', 'down'],
		['refuses to say', 'refuses'],
		['has no version ids yet', 'old']
	])('stays open when storage %s', async (_, how) => {
		const world = new World();
		const again = await lost(world);
		if (how === 'old') world.takes = false;
		else
			world.onStorage = (r) => {
				if (!r.url.includes('op=delete_objects')) return undefined;
				if (how === 'down') throw new TypeError('network');
				return xml('<Error><Code>AccessDenied</Code></Error>', 403);
			};
		// A passing failure: the page tries again, and offers Retry after that.
		expect(await again()).toMatchObject({ status: 503, code: undefined });
	});
});

it('marks a taken name, at the start of an upload and at its end', async () => {
	const world = new World();
	const files = world.as('owner');
	const t = (await files.startUpload('two', 'a.bin', big().length, '', ORIGIN)) as MultipartTarget;
	const g = await files.uploadGrant('two', t.token, 'multipart');
	const parts: object[] = [];
	for (const n of [1, 2]) {
		const part = big().slice((n - 1) * PART_SIZE, n * PART_SIZE);
		parts.push({ part: n, etag: (await files.putPart(g, n, stream(part), part.length)).etag });
	}
	world.put('two/a.bin', 'someone else');
	for (const again of [false, true])
		expect(await answerOf(files, 'two', { token: t.token, parts, again })).toMatchObject({
			status: 409,
			code: 'taken'
		});
	const request = new Request(`${ORIGIN}/buckets/two/upload`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ key: 'a.bin', size: 1 })
	});
	const event = { locals: { files }, params: { bucket: 'two' }, request, url: new URL(ORIGIN) };
	const res = await startRoute(event as unknown as Parameters<typeof startRoute>[0]);
	expect(res.status).toBe(409);
	expect(await res.json()).toMatchObject({ message: '"a.bin" already exists.', code: 'taken' });
});

it('never advises to delete the file at a taken name: it can be the only copy', async () => {
	const world = new World();
	const files = world.as('owner');
	world.put('one/a.txt', 'someone else');
	world.put('two/taken.txt', 'the only copy');
	const to = { key: 'a.txt', toBucket: 'two', toKey: 'taken.txt' };
	const asked = await request(files, ['one', 'a.txt'], ['two', 'taken.txt'], false);
	for (const step of [
		() => files.confirmMove('one', to),
		() => files.startCopy('one', asked, ORIGIN),
		() => files.startUpload('two', 'taken.txt', 1, '', ORIGIN)
	]) {
		const err = await refusal(step());
		expect(err.status).toBe(409);
		expect(err.hint).toContain('Choose another name');
		expect(err.hint).not.toMatch(/or delete|delete (that|the|it)[^.]* first/i);
	}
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
	world.put('one/custom.txt', 'c', {
		headers: { 'cache-control': 'no-transform', 'x-amz-meta-note': 'no-transform' }
	});
	expect((await files.details('one', 'custom.txt')).unkept).toEqual(['x-amz-meta-note']);
	world.put('one/plain.txt', 'p', { headers: { 'cache-control': 'no-transform' } });
	expect((await files.details('one', 'plain.txt')).unkept).toEqual([]);
	world.put('one/z.txt', 'z', { headers: { 'content-encoding': 'br' } });
	const err = await refusal(copy(files, ['one', 'z.txt'], ['one', 'y.txt']));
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
