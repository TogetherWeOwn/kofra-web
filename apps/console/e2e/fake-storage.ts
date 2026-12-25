import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

export const FAKE = {
	host: '127.0.0.1:4178',
	region: 'auto',
	adminToken: 'fake-admin-token-0123456789',
	consoleKeyId: 'AKVLCONSOLE0000000001',
	consoleSecret: 'fake-console-secret-0123456789abcdef',
	ownerKeyId: 'AKVLOWNERKEY00000002',
	appKeyId: 'AKVLAPPKEY0000000003'
} as const;

/** Written out here too, so a wrong name in the console fails its tests. */
export const GENERATION_HEADER = 'x-kofra-generation';

type Perm = 'ro' | 'rw';
interface Obj {
	body: Uint8Array;
	type: string;
	etag: string;
	modified: number;
}
interface Upload {
	key: string;
	type: string;
	initiated?: number;
	parts: Map<number, { body: Uint8Array; etag: string }>;
}
interface Bucket {
	name: string;
	id: string;
	created: number;
	objects: Map<string, Obj>;
	uploads: Map<string, Upload>;
	/** Set once anything was written: such a bucket is never deleted (as the service does). */
	held: boolean;
}
interface Key {
	id: string;
	secret: string;
	created: number;
	grants: Map<string, Perm>;
}

const md5 = (b: Uint8Array) => createHash('md5').update(b).digest('hex');
const sha256 = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex');
const hmac = (k: string | Buffer, d: string) => createHmac('sha256', k).update(d).digest();
const xmlEsc = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!
	);
const enc3986 = (s: string) =>
	encodeURIComponent(s).replace(
		/[!'()*]/g,
		(c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()
	);

function s3Error(status: number, code: string, message = code): Response {
	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${xmlEsc(message)}</Message></Error>`,
		{ status, headers: { 'content-type': 'application/xml' } }
	);
}
const adminError = (status: number, error: string, message = error) =>
	Response.json({ error, message }, { status });
const xml = (body: string, headers: Record<string, string> = {}) =>
	new Response(`<?xml version="1.0" encoding="UTF-8"?>${body}`, {
		headers: { 'content-type': 'application/xml', ...headers }
	});

function queryPairs(raw: string): [string, string][] {
	if (!raw) return [];
	return raw.split('&').map((p) => {
		const i = p.indexOf('=');
		const k = i < 0 ? p : p.slice(0, i);
		const v = i < 0 ? '' : p.slice(i + 1);
		return [decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, '%20'))];
	});
}

function canonicalQuery(pairs: [string, string][]): string {
	return pairs
		.map(([k, v]) => [enc3986(k), enc3986(v)] as const)
		.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
		.map(([k, v]) => `${k}=${v}`)
		.join('&');
}

function signingKey(secret: string, day: string, region: string) {
	return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), 's3'), 'aws4_request');
}

const same = (a: string, b: string) =>
	a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const plain = (s: string) =>
	s.replace(
		/&(amp|lt|gt|quot|apos);/g,
		(_, name: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[name]!
	);

/** A version id for every stored object: another object is another version, whatever it holds. */
export class Generations {
	#ids = new WeakMap<object, string>();
	#n = 0;
	of(object: object): string {
		let id = this.#ids.get(object);
		if (!id) {
			id = `g_${(++this.#n).toString(16).padStart(29, '0')}`;
			this.#ids.set(object, id);
		}
		return id;
	}
}

/**
 * DeleteObjects as storage judges it. `at` gives the object now at a place, `copied` the one a
 * finished upload stored there. Every object must name a version: the console asks for no less.
 */
export function deleteVersions(
	body: string,
	bucket: string,
	store: {
		generations: Generations;
		at(bucket: string, key: string): object | undefined;
		copied(uploadId: string, bucket: string, key: string): object | undefined;
		remove(bucket: string, key: string): void;
	}
): Response {
	const start = '<Delete><Quiet>false</Quiet><Object>';
	const end = '</Object></Delete>';
	if (!body.startsWith(start) || !body.endsWith(end)) throw new Error(`not a delete: ${body}`);
	const entries = body.slice(start.length, -end.length).split('</Object><Object>');
	const lines = entries.map((entry) => {
		const m =
			/^<Key>([^<]+)<\/Key><Generation>(g_[0-9a-f]{29})<\/Generation>(?:<WhileCopied><Bucket>([^<]+)<\/Bucket><Key>([^<]+)<\/Key><UploadId>([^<]+)<\/UploadId><\/WhileCopied>)?$/.exec(
				entry
			);
		if (!m) throw new Error(`a delete that names no version: ${entry}`);
		const key = plain(m[1]!);
		const failed = (code: string) =>
			`<Error><Key>${m[1]}</Key><Code>${code}</Code><Message>m</Message></Error>`;
		if (m[3] !== undefined) {
			const place = [plain(m[3]), plain(m[4]!)] as const;
			const copy = store.copied(plain(m[5]!), ...place);
			if (!copy || store.at(...place) !== copy) return failed('DestinationChanged');
		}
		const now = store.at(bucket, key);
		if (!now) return failed('NoSuchKey');
		if (store.generations.of(now) !== m[2]) return failed('PreconditionFailed');
		store.remove(bucket, key);
		return `<Deleted><Key>${m[1]}</Key></Deleted>`;
	});
	return xml(`<DeleteResult>${lines.join('')}</DeleteResult>`);
}

export class FakeStorage {
	/** Storage before version ids: it names none and refuses a delete by one. */
	old = false;
	/** Rebuilt since: the files and their versions are back, which upload stored them is not. */
	forgot = false;
	#generations = new Generations();
	#completed = new Map<string, { bucket: string; key: string; object: Obj }>();
	buckets = new Map<string, Bucket>();
	keys = new Map<string, Key>();
	calls: string[] = [];
	seeded = true;
	pageSize = 1000;
	now: () => number = () => Date.now();
	#ids = 0;

	constructor() {
		this.reset();
	}

	reset() {
		this.buckets.clear();
		this.keys.clear();
		this.calls = [];
		this.seeded = true;
		this.old = this.forgot = false;
		this.#completed.clear();
		this.pageSize = 1000;
		const t = Date.UTC(2026, 10, 13, 12);
		const add = (name: string, created: number) => {
			const b: Bucket = {
				name,
				id: `b_${name}`,
				created,
				objects: new Map(),
				uploads: new Map(),
				held: false
			};
			this.buckets.set(name, b);
			return b;
		};
		const files = add('files', t);
		const put = (b: Bucket, key: string, text: string, type = 'text/plain') => {
			const body = new TextEncoder().encode(text);
			b.objects.set(key, { body, type, etag: `"${md5(body)}"`, modified: t + 3600_000 });
			b.held = true;
		};
		put(files, 'docs/readme.txt', 'Read me first.\n');
		put(files, 'docs/plans/2027.txt', 'Plans.\n');
		put(files, 'photos/beach.jpg', 'not really a photo', 'image/jpeg');
		put(files, 'notes.txt', 'Top-level notes.\n');
		for (let i = 0; i < 230; i++)
			put(files, `many/file-${String(i).padStart(3, '0')}.txt`, `file ${i}\n`);
		const nntune = add('nntune', t + 86_400_000);
		put(nntune, 'library/track.flac', 'fake audio', 'audio/flac');
		add('scratch', t + 2 * 86_400_000);
		this.keys.set(FAKE.consoleKeyId, {
			id: FAKE.consoleKeyId,
			secret: FAKE.consoleSecret,
			created: t,
			grants: new Map([
				['files', 'rw'],
				['scratch', 'rw']
			])
		});
		this.keys.set(FAKE.ownerKeyId, {
			id: FAKE.ownerKeyId,
			secret: `owner-${'o'.repeat(30)}`,
			created: t + 1000,
			grants: new Map([['files', 'rw']])
		});
		this.keys.set(FAKE.appKeyId, {
			id: FAKE.appKeyId,
			secret: `app-${'p'.repeat(30)}`,
			created: t + 2000,
			grants: new Map([['nntune', 'rw']])
		});
	}

	/** 30 pages of keys or counted buckets, more than the 20 the console reads. The first keys sort before the console's own. */
	crowd(kind: 'keys' | 'first-keys' | 'buckets') {
		this.pageSize = 3;
		for (let i = 0; i < 90; i++) {
			const n = String(i).padStart(4, '0');
			const id = `AKVL${kind === 'keys' ? 'ZZZZZZZZZZZZ' : '000000000000'}${n}`;
			if (kind !== 'buckets')
				this.keys.set(id, {
					id,
					secret: `crowd-${n}`,
					created: Date.UTC(2026, 10, 1),
					grants: new Map([['files', 'ro']])
				});
			else
				this.buckets.set(`zz-${n}`, {
					name: `zz-${n}`,
					id: `b_zz-${n}`,
					created: Date.UTC(2026, 10, 1),
					objects: new Map(),
					uploads: new Map(),
					held: true
				});
		}
	}

	#page<T>(all: T[], id: (item: T) => string, url: URL): [T[], string | null] {
		const after = url.searchParams.get('after') ?? '';
		const rest = all.filter((item) => id(item) > after);
		const page = rest.slice(0, this.pageSize);
		return [page, rest.length > page.length ? id(page.at(-1)!) : null];
	}

	fetch = async (request: Request): Promise<Response> => {
		const url = new URL(request.url);
		const rawQuery = url.search.slice(1);
		this.calls.push(`${request.method} ${url.pathname}`);
		try {
			if (url.pathname === '/_admin' || url.pathname.startsWith('/_admin/'))
				return await this.#admin(request, url);
			return await this.#s3(request, url, rawQuery);
		} catch (err) {
			return s3Error(500, 'InternalError', err instanceof Error ? err.message : 'error');
		}
	};

	#bearer(request: Request) {
		const auth = request.headers.get('authorization') ?? '';
		return auth.startsWith('Bearer ') && same(auth.slice(7), FAKE.adminToken);
	}

	async #admin(request: Request, url: URL): Promise<Response> {
		if (!this.#bearer(request)) return adminError(403, 'AccessDenied');
		const path = url.pathname.slice('/_admin'.length);
		const m = request.method;
		const body = async () => JSON.parse(await request.text()) as Record<string, unknown>;
		if (path === '/status')
			return adminError(500, 'NeverCallStatus', 'The console must not call this route.');
		if (path === '/keys' && m === 'GET') {
			const [page, next] = this.#page(
				[...this.keys.values()].sort((a, b) => a.id.localeCompare(b.id)),
				(k) => k.id,
				url
			);
			const keys = page.map((k) => ({
				access_key_id: k.id,
				status: 'active',
				created_at: k.created,
				grants: [...k.grants].map(([bucket, perm]) => ({ bucket, perm }))
			}));
			return Response.json({ keys, next });
		}
		if (path === '/keys' && m === 'POST') {
			const b = await body();
			const perm = b.perm;
			const names = b.buckets;
			if (perm !== 'ro' && perm !== 'rw') return adminError(400, 'InvalidArgument');
			if (!Array.isArray(names) || names.length < 1 || names.length > 32)
				return adminError(400, 'InvalidArgument');
			for (const n of names)
				if (!this.buckets.has(String(n))) return adminError(404, 'NoSuchBucket');
			const id = `AKVLNEW${String(++this.#ids).padStart(13, '0')}`;
			const secret = `secret${String(this.#ids).padStart(34, 'x')}`;
			this.keys.set(id, {
				id,
				secret,
				created: this.now(),
				grants: new Map(names.map((n) => [String(n), perm]))
			});
			return Response.json({ access_key_id: id, secret, perm });
		}
		const grant = /^\/keys\/([A-Z0-9]+)\/grants$/.exec(path);
		if (grant && m === 'POST') {
			const key = this.keys.get(grant[1]!);
			const b = await body();
			if (b.perm !== 'ro' && b.perm !== 'rw') return adminError(400, 'InvalidArgument');
			if (!this.buckets.has(String(b.bucket))) return adminError(404, 'NoSuchBucket');
			if (!key) return adminError(404, 'NoSuchAccessKey');
			if (String(b.bucket) === 'fail-grant') return adminError(500, 'InternalError');
			const had = key.grants.get(String(b.bucket));
			if (had === 'rw' && b.perm === 'ro') return adminError(409, 'GrantNarrowingRefused');
			key.grants.set(String(b.bucket), b.perm);
			return Response.json({ access_key_id: key.id, bucket: b.bucket, perm: b.perm });
		}
		const revoke = /^\/keys\/([A-Z0-9]+)$/.exec(path);
		if (revoke && m === 'DELETE') {
			if (!this.keys.delete(revoke[1]!)) return adminError(404, 'NoSuchAccessKey');
			return new Response(null, { status: 204 });
		}
		if (path === '/buckets' && m === 'POST') {
			const b = await body();
			const name = String(b.name);
			if (typeof b.disposable !== 'boolean') return adminError(400, 'InvalidArgument');
			if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name))
				return adminError(400, 'InvalidBucketName');
			if (this.buckets.has(name)) return adminError(409, 'BucketAlreadyExists');
			this.buckets.set(name, {
				name,
				id: `b_${name}`,
				created: this.now(),
				objects: new Map(),
				uploads: new Map(),
				held: false
			});
			return Response.json({ name, disposable: b.disposable, created_at: this.now() });
		}
		if (path === '/usage/buckets' && m === 'GET') {
			// Buckets that never held a file have no counter row yet, as in the service.
			const [page, next_after] = this.#page(
				[...this.buckets.values()].filter((b) => b.held).sort((a, b) => a.id.localeCompare(b.id)),
				(b) => b.id,
				url
			);
			const buckets = page.map((b) => ({
				bucket_id: b.id,
				name: b.name,
				live_objects: b.objects.size,
				live_bytes: [...b.objects.values()].reduce((n, o) => n + o.body.length, 0)
			}));
			return Response.json({ seeded: this.seeded, buckets, next_after });
		}
		return adminError(404, 'NotFound');
	}

	async #auth(request: Request, url: URL, rawQuery: string): Promise<Key | Response> {
		const host = request.headers.get('host') ?? url.host;
		const pairs = queryPairs(rawQuery);
		const auth = request.headers.get('authorization');
		let keyId: string,
			scope: string,
			signed: string[],
			signature: string,
			date: string,
			payload: string;
		let canonicalPairs = pairs;
		if (auth) {
			const m =
				/^AWS4-HMAC-SHA256 Credential=([^/]+)\/([^,]+), SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(
					auth
				);
			if (!m) return s3Error(403, 'AccessDenied', 'bad authorization');
			[, keyId, scope, , signature] = m as unknown as [string, string, string, string, string];
			signed = m[3]!.split(';');
			date = request.headers.get('x-amz-date') ?? '';
			payload = request.headers.get('x-amz-content-sha256') ?? '';
		} else {
			const q = new Map(pairs);
			const cred = q.get('X-Amz-Credential') ?? '';
			const i = cred.indexOf('/');
			if (i < 0) return s3Error(403, 'AccessDenied', 'no credentials');
			keyId = cred.slice(0, i);
			scope = cred.slice(i + 1);
			signed = (q.get('X-Amz-SignedHeaders') ?? '').split(';');
			signature = q.get('X-Amz-Signature') ?? '';
			date = q.get('X-Amz-Date') ?? '';
			payload = 'UNSIGNED-PAYLOAD';
			const expires = Number(q.get('X-Amz-Expires'));
			const t = Date.UTC(
				+date.slice(0, 4),
				+date.slice(4, 6) - 1,
				+date.slice(6, 8),
				+date.slice(9, 11),
				+date.slice(11, 13),
				+date.slice(13, 15)
			);
			if (!(expires >= 1 && expires <= 604800) || this.now() > t + expires * 1000)
				return s3Error(403, 'AccessDenied', 'expired');
			canonicalPairs = pairs.filter(([k]) => k !== 'X-Amz-Signature');
		}
		const key = this.keys.get(keyId);
		if (!key) return s3Error(403, 'InvalidAccessKeyId');
		const headerValue = (n: string) =>
			n === 'host' ? host : (request.headers.get(n) ?? '').trim().replace(/\s+/g, ' ');
		const canonical = [
			request.method,
			url.pathname,
			canonicalQuery(canonicalPairs),
			signed.map((n) => `${n}:${headerValue(n)}\n`).join(''),
			signed.join(';'),
			payload
		].join('\n');
		const [day, region] = scope.split('/');
		const toSign = ['AWS4-HMAC-SHA256', date, scope, sha256(canonical)].join('\n');
		const expected = hmac(signingKey(key.secret, day!, region!), toSign).toString('hex');
		if (!same(expected, signature)) return s3Error(403, 'SignatureDoesNotMatch');
		if (!signed.includes('host')) return s3Error(403, 'AccessDenied', 'host not signed');
		return key;
	}

	async #s3(request: Request, url: URL, rawQuery: string): Promise<Response> {
		const parts = url.pathname.split('/');
		const bucketName = decodeURIComponent(parts[1] ?? '');
		const key = parts.length > 2 ? parts.slice(2).map(decodeURIComponent).join('/') : undefined;
		const q = new Map(queryPairs(rawQuery));
		const m = request.method;

		// DeleteBucket takes the admin token, as in the service.
		if (m === 'DELETE' && bucketName && key === undefined && this.#bearer(request)) {
			const b = this.buckets.get(bucketName);
			if (!b) return s3Error(404, 'NoSuchBucket');
			if (b.objects.size || b.uploads.size || b.held) return s3Error(409, 'BucketNotEmpty');
			this.buckets.delete(bucketName);
			for (const k of this.keys.values()) k.grants.delete(bucketName);
			return new Response(null, { status: 204 });
		}

		const who = await this.#auth(request, url, rawQuery);
		if (who instanceof Response) return who;

		if (!bucketName) {
			if (m !== 'GET') return s3Error(405, 'MethodNotAllowed');
			const list = [...who.grants.keys()]
				.map((n) => this.buckets.get(n))
				.filter((b): b is Bucket => !!b)
				.sort((a, b) => a.name.localeCompare(b.name));
			return xml(
				`<ListAllMyBucketsResult><Buckets>${list
					.map(
						(b) =>
							`<Bucket><Name>${b.name}</Name><CreationDate>${new Date(b.created).toISOString()}</CreationDate></Bucket>`
					)
					.join('')}</Buckets></ListAllMyBucketsResult>`
			);
		}
		const b = this.buckets.get(bucketName);
		if (!b) return s3Error(404, 'NoSuchBucket');
		const perm = who.grants.get(bucketName);
		const write = !(m === 'GET' || m === 'HEAD');
		if (!perm || (write && perm !== 'rw')) return s3Error(403, 'AccessDenied');

		if (key === undefined || key === '') {
			if (m === 'GET' && q.has('uploads')) {
				const max = Number(q.get('max-uploads') ?? 1000);
				const ups = [...b.uploads].slice(0, max);
				return xml(
					`<ListMultipartUploadsResult><Bucket>${b.name}</Bucket><IsTruncated>${b.uploads.size > max}</IsTruncated>${ups
						.map(
							([id, u]) =>
								`<Upload><Key>${xmlEsc(u.key)}</Key><UploadId>${id}</UploadId><Initiated>${new Date(u.initiated ?? this.now()).toISOString()}</Initiated></Upload>`
						)
						.join('')}</ListMultipartUploadsResult>`
				);
			}
			if (m === 'GET' && q.get('list-type') === '2') return this.#list(b, q);
			if (m === 'POST' && q.has('delete')) {
				const sum = createHash('sha256').update(
					new Uint8Array(await request.clone().arrayBuffer())
				);
				if (request.headers.get('x-amz-checksum-sha256') !== sum.digest('base64'))
					return s3Error(400, 'InvalidRequest');
				if (this.old) return s3Error(400, 'InvalidRequest');
				return deleteVersions(await request.text(), b.name, {
					generations: this.#generations,
					at: (bucket, k) => this.buckets.get(bucket)?.objects.get(k),
					copied: (id, bucket, k) => {
						if (this.forgot) return undefined;
						const done = this.#completed.get(id);
						return done?.bucket === bucket && done.key === k ? done.object : undefined;
					},
					remove: (_, k) => b.objects.delete(k)
				});
			}
			return s3Error(400, 'InvalidRequest');
		}

		const obj = b.objects.get(key);
		if (m === 'HEAD' || (m === 'GET' && !q.has('uploadId'))) {
			if (!obj)
				return m === 'HEAD' ? new Response(null, { status: 404 }) : s3Error(404, 'NoSuchKey');
			const headers = {
				'content-type': obj.type,
				'content-length': String(obj.body.length),
				etag: obj.etag,
				'last-modified': new Date(obj.modified).toUTCString(),
				...(!this.old && { [GENERATION_HEADER]: this.#generations.of(obj) })
			};
			return new Response(m === 'HEAD' ? null : (obj.body as Uint8Array<ArrayBuffer>), { headers });
		}
		if (m === 'PUT' && !q.has('uploadId')) {
			if (request.headers.get('if-none-match') === '*' && obj)
				return s3Error(412, 'PreconditionFailed');
			const body = new Uint8Array(await request.arrayBuffer());
			const declared = request.headers.get('content-length');
			if (declared !== null && Number(declared) !== body.length)
				return s3Error(400, 'IncompleteBody');
			b.objects.set(key, {
				body,
				type: request.headers.get('content-type') ?? 'application/octet-stream',
				etag: `"${md5(body)}"`,
				modified: this.now()
			});
			b.held = true;
			return new Response(null, { headers: { etag: `"${md5(body)}"` } });
		}
		if (m === 'POST' && q.has('uploads')) {
			const id = `up${++this.#ids}`;
			b.uploads.set(id, {
				initiated: this.now(),
				key,
				type: request.headers.get('content-type') ?? 'application/octet-stream',
				parts: new Map()
			});
			b.held = true;
			return xml(
				`<InitiateMultipartUploadResult><Bucket>${b.name}</Bucket><Key>${xmlEsc(key)}</Key><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`
			);
		}
		const complete = (etag: string) =>
			xml(
				`<CompleteMultipartUploadResult><Key>${xmlEsc(key)}</Key><ETag>${xmlEsc(etag)}</ETag></CompleteMultipartUploadResult>`
			);
		const done = this.#completed.get(q.get('uploadId') ?? '');
		// Sent again after it succeeded: the first result, whatever the key holds by now.
		if (m === 'POST' && done?.bucket === b.name && done.key === key)
			return complete(done.object.etag);
		const up = b.uploads.get(q.get('uploadId') ?? '');
		if (q.has('uploadId') && (!up || up.key !== key)) return s3Error(404, 'NoSuchUpload');
		if (m === 'PUT' && up) {
			const n = Number(q.get('partNumber'));
			const body = new Uint8Array(await request.arrayBuffer());
			const etag = `"${md5(body)}"`;
			up.parts.set(n, { body, etag });
			return new Response(null, { headers: { etag } });
		}
		if (m === 'POST' && up) {
			if (request.headers.get('if-none-match') === '*' && obj)
				return s3Error(412, 'PreconditionFailed');
			const text = await request.text();
			const listed = [
				...text.matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]*)<\/ETag>/g)
			].map((x) => ({
				n: Number(x[1]),
				etag: x[2]!.replace(/&quot;/g, '"')
			}));
			const chunks: Uint8Array[] = [];
			for (const p of listed) {
				const have = up.parts.get(p.n);
				if (!have || have.etag !== p.etag) return s3Error(400, 'InvalidPart');
				chunks.push(have.body);
			}
			const total = chunks.reduce((n, c) => n + c.length, 0);
			const body = new Uint8Array(total);
			let at = 0;
			for (const c of chunks) {
				body.set(c, at);
				at += c.length;
			}
			const etag = `"${md5(body)}-${listed.length}"`;
			const object = { body, type: up.type, etag, modified: this.now() };
			b.objects.set(key, object);
			this.#completed.set(q.get('uploadId')!, { bucket: b.name, key, object });
			b.uploads.delete(q.get('uploadId')!);
			return complete(etag);
		}
		if (m === 'DELETE' && up) {
			b.uploads.delete(q.get('uploadId')!);
			return new Response(null, { status: 204 });
		}
		return s3Error(400, 'InvalidRequest');
	}

	#list(b: Bucket, q: Map<string, string>): Response {
		const prefix = q.get('prefix') ?? '';
		const delimiter = q.get('delimiter') ?? '';
		const max = Math.min(1000, Number(q.get('max-keys') ?? 1000));
		const after = q.get('continuation-token') ?? '';
		const entries: { kind: 'file' | 'folder'; name: string }[] = [];
		const folders = new Set<string>();
		for (const k of [...b.objects.keys()].sort()) {
			if (!k.startsWith(prefix)) continue;
			const rest = k.slice(prefix.length);
			const cut = delimiter ? rest.indexOf(delimiter) : -1;
			if (cut >= 0) {
				const f = prefix + rest.slice(0, cut + delimiter.length);
				if (!folders.has(f)) {
					folders.add(f);
					entries.push({ kind: 'folder', name: f });
				}
			} else entries.push({ kind: 'file', name: k });
		}
		entries.sort((x, y) => x.name.localeCompare(y.name));
		const start = after ? entries.findIndex((e) => e.name > after) : 0;
		const pageEntries = start < 0 ? [] : entries.slice(start, start + max);
		const truncated = start >= 0 && start + max < entries.length;
		const e = (s: string) =>
			q.get('encoding-type') === 'url' ? enc3986(s).replace(/%2F/g, '/') : xmlEsc(s);
		const body = pageEntries
			.map((x) => {
				if (x.kind === 'folder')
					return `<CommonPrefixes><Prefix>${e(x.name)}</Prefix></CommonPrefixes>`;
				const o = b.objects.get(x.name)!;
				return `<Contents><Key>${e(x.name)}</Key><LastModified>${new Date(o.modified).toISOString()}</LastModified><ETag>${xmlEsc(o.etag)}</ETag><Size>${o.body.length}</Size></Contents>`;
			})
			.join('');
		const next = truncated
			? `<NextContinuationToken>${xmlEsc(pageEntries.at(-1)!.name)}</NextContinuationToken>`
			: '';
		return xml(
			`<ListBucketResult><Name>${b.name}</Name>${q.get('encoding-type') === 'url' ? '<EncodingType>url</EncodingType>' : ''}<Prefix>${e(prefix)}</Prefix><KeyCount>${pageEntries.length}</KeyCount><MaxKeys>${max}</MaxKeys><IsTruncated>${truncated}</IsTruncated>${next}${body}</ListBucketResult>`
		);
	}
}

export function serve(port: number) {
	const fake = new FakeStorage();
	const server = createServer(async (req, res) => {
		const url = `http://${req.headers.host ?? `127.0.0.1:${port}`}${req.url ?? '/'}`;
		if (req.url === '/__test/reset' && req.method === 'POST') {
			fake.reset();
			res.writeHead(204).end();
			return;
		}
		if (req.url?.startsWith('/__test/crowd/') && req.method === 'POST') {
			fake.crowd(req.url.split('/').at(-1) as Parameters<FakeStorage['crowd']>[0]);
			res.writeHead(204).end();
			return;
		}
		if (req.url === '/__test/old' && req.method === 'POST') {
			fake.old = true;
			res.writeHead(204).end();
			return;
		}
		if (req.url === '/__test/forget' && req.method === 'POST') {
			fake.forgot = true;
			res.writeHead(204).end();
			return;
		}
		if (req.url === '/__test/recount' && req.method === 'POST') {
			fake.seeded = false;
			res.writeHead(204).end();
			return;
		}
		if (req.url === '/__test/age-uploads' && req.method === 'POST') {
			for (const b of fake.buckets.values())
				for (const u of b.uploads.values()) u.initiated = Date.now() - 14 * 3600_000;
			res.writeHead(204).end();
			return;
		}
		const at = /^\/__test\/object\/([^/]+)\/(.+)$/.exec(req.url ?? '');
		if (at) {
			// Someone else stores another file at this name, or deletes the one there.
			const { objects } = fake.buckets.get(at[1]!)!;
			const body = new TextEncoder().encode('of someone else');
			if (req.method === 'DELETE') objects.delete(at[2]!);
			else objects.set(at[2]!, { body, type: '', etag: '"other"', modified: Date.now() });
			res.writeHead(204).end();
			return;
		}
		if (req.url === '/__test/uploads') {
			const open = [...fake.buckets.values()].reduce((n, b) => n + b.uploads.size, 0);
			res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ open }));
			return;
		}
		if (req.url === '/__test/calls') {
			res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(fake.calls));
			return;
		}
		const headers = new Headers();
		for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
		const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
		const request = new Request(url, {
			method: req.method,
			headers,
			body: hasBody ? (Readable.toWeb(req) as ReadableStream<Uint8Array>) : undefined,
			duplex: 'half'
		} as RequestInit);
		const answer = await fake.fetch(request);
		res.writeHead(answer.status, Object.fromEntries(answer.headers));
		res.end(Buffer.from(await answer.arrayBuffer()));
	});
	server.listen(port, '127.0.0.1');
	return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const port = Number(process.argv[2] ?? 4178);
	serve(port);
	console.log(`fake storage on http://127.0.0.1:${port}`);
}
