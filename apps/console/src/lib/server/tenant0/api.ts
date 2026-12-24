import catalogue from '@kofra/api/errors.json';
import type { components } from '@kofra/api';
import type { Tenant0Config } from '../config.js';
import { StorageError, type KeySummary, type Perm, type StorageClient } from '../storage/client.js';
import type { LogEvent } from '../../../../../../packages/worker-observability/log-event.js';

type S = components['schemas'];
type Problem = S['Problem'];

export const LOCAL_TOKEN = 'kofra_tok_tenant0';
export const WORKSPACE_ID = 'ws_0';

const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const KEY_ID = /^[A-Z0-9]{16,128}$/;
const PRESIGN_MAX = 900;
const MAX_GRANTS = 32;

interface CatalogueEntry {
	code: string;
	status: number;
	title: string;
	retryable: boolean;
	hint: string;
	type: string;
	docs_url: string;
}
const ERRORS = new Map(
	(catalogue as { errors: CatalogueEntry[] }).errors.map((e) => [e.code, e] as const)
);

export class HttpProblem extends Error {
	constructor(
		readonly code: string,
		readonly detail: string,
		readonly fieldErrors?: S['FieldError'][],
		readonly allow?: string
	) {
		super(detail);
	}
}

const invalid = (pointer: string, detail: string) =>
	new HttpProblem('validation_failed', 'The request is not valid.', [
		{ pointer, code: 'invalid', detail }
	]);

export const iso = (ms: number) =>
	new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');

const fromPerm = (p: Perm): S['Grant']['access'] => (p === 'rw' ? 'read_write' : 'read');
const toPerm = (a: string): Perm | null => (a === 'read_write' ? 'rw' : a === 'read' ? 'ro' : null);

export function mapStorage(
	err: unknown,
	subject: { bucket?: string; key?: string } = {}
): HttpProblem {
	if (err instanceof HttpProblem) return err;
	if (err instanceof StorageError) {
		switch (err.code) {
			case 'NoSuchBucket':
				return new HttpProblem('bucket_not_found', `There is no bucket "${subject.bucket ?? ''}".`);
			case 'NoSuchAccessKey':
				return new HttpProblem('key_not_found', `There is no access key "${subject.key ?? ''}".`);
			case 'BucketAlreadyExists':
				return new HttpProblem(
					'bucket_already_exists',
					`The name "${subject.bucket ?? ''}" is taken.`
				);
			case 'InvalidBucketName':
				return new HttpProblem('invalid_bucket_name', 'That is not a valid bucket name.');
			case 'BucketNotEmpty':
				return new HttpProblem(
					'bucket_not_empty',
					`The bucket "${subject.bucket ?? ''}" has held files or uploads before, so it is kept. An empty bucket costs nothing.`
				);
			case 'GrantNarrowingRefused':
				return new HttpProblem(
					'grant_narrowing_refused',
					'Access a key already has is never narrowed.'
				);
			case 'AccessDenied':
				return new HttpProblem(
					'role_forbidden',
					'The console is not allowed to do that in this bucket.'
				);
			case 'SlowDown':
			case 'ServiceUnavailable':
				return new HttpProblem('service_unavailable', 'Storage is busy. Try again in a minute.');
		}
		if (err.status === 429) return new HttpProblem('rate_limited', 'Too many requests.');
		if (err.status === 503)
			return new HttpProblem('service_unavailable', 'Storage is busy. Try again in a minute.');
		return new HttpProblem('internal_error', 'Something went wrong.');
	}
	if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))
		return new HttpProblem(
			'service_unavailable',
			'Storage did not answer in time. Try again in a minute.'
		);
	return new HttpProblem('internal_error', 'Something went wrong.');
}

function problemResponse(err: HttpProblem, requestId: string): Response {
	const entry = ERRORS.get(err.code) ?? ERRORS.get('internal_error')!;
	const problem: Problem = {
		type: entry.type,
		title: entry.title,
		status: entry.status,
		code: entry.code,
		detail: err.detail,
		hint: entry.hint,
		docs_url: entry.docs_url,
		request_id: requestId,
		retryable: entry.retryable,
		...(err.fieldErrors ? { errors: err.fieldErrors } : {})
	};
	const headers = new Headers({
		'content-type': 'application/problem+json',
		'kofra-request-id': requestId
	});
	if (err.allow) headers.set('allow', err.allow);
	return new Response(JSON.stringify(problem), { status: entry.status, headers });
}

function only(q: URLSearchParams, allowed: string[]) {
	for (const name of q.keys())
		if (!allowed.includes(name))
			throw new HttpProblem('validation_failed', 'The request is not valid.', [
				{
					pointer: `/query/${name}`,
					code: 'unknown',
					detail: `${name} is not a parameter of this operation.`
				}
			]);
}

function limitOf(q: URLSearchParams, fallback = 100): number {
	const raw = q.get('limit');
	if (raw === null) return fallback;
	const n = Number(raw);
	if (!/^[0-9]{1,3}$/.test(raw) || n < 1 || n > 200)
		throw invalid('/query/limit', 'limit is 1 to 200.');
	return n;
}

/** `cut`: `all` stops at the page cap, so the list has more and the page after it fails. */
function page<T>(all: T[], q: URLSearchParams, cut = false) {
	const limit = limitOf(q);
	const cursor = q.get('cursor');
	let start = 0;
	if (cursor !== null) {
		const m = /^c([0-9]{1,9})$/.exec(cursor);
		if (!m) throw new HttpProblem('invalid_cursor', 'The cursor is not one this list issued.');
		start = Number(m[1]);
		if (cut && start >= all.length)
			throw new HttpProblem('internal_error', 'The rest of this list could not be read.');
	}
	const data = all.slice(start, start + limit);
	const end = Math.min(start + limit, all.length);
	return { data, next_cursor: cut || end < all.length ? `c${end}` : null };
}

const dryRun = (q: URLSearchParams) => {
	const v = q.get('dry_run');
	if (v === null || v === 'false') return false;
	if (v === 'true') return true;
	throw invalid('/query/dry_run', 'dry_run is true or false.');
};

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
	if (!(request.headers.get('content-type') ?? '').startsWith('application/json'))
		throw new HttpProblem('unsupported_media_type', 'Send the body as application/json.');
	const text = await request.text();
	if (text.length > 64 * 1024) throw new HttpProblem('payload_too_large', 'The body is too large.');
	try {
		const v: unknown = JSON.parse(text);
		if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('shape');
		return v as Record<string, unknown>;
	} catch {
		throw invalid('', 'The body is not a JSON object.');
	}
}

function known(body: Record<string, unknown>, fields: string[]) {
	for (const k of Object.keys(body))
		if (!fields.includes(k))
			throw new HttpProblem('unknown_field', `The field "${k}" is not part of this request.`, [
				{ pointer: `/${k}`, code: 'unknown', detail: `${k} is not a field of this request.` }
			]);
}

interface GrantInput {
	bucket: string;
	access: S['Grant']['access'];
}

function grantsOf(v: unknown, pointer = '/grants'): GrantInput[] {
	if (!Array.isArray(v) || v.length < 1 || v.length > MAX_GRANTS)
		throw invalid(pointer, `Give 1 to ${MAX_GRANTS} grants.`);
	const seen = new Set<string>();
	return v.map((g, i) => {
		const bucket = (g as { bucket?: unknown })?.bucket;
		const access = (g as { access?: unknown })?.access;
		if (typeof bucket !== 'string' || !BUCKET_NAME.test(bucket))
			throw invalid(`${pointer}/${i}/bucket`, 'Not a bucket name.');
		if (access !== 'read' && access !== 'read_write')
			throw invalid(`${pointer}/${i}/access`, 'access is read or read_write.');
		if (seen.has(bucket)) throw invalid(`${pointer}/${i}/bucket`, 'Each bucket at most once.');
		seen.add(bucket);
		return { bucket, access };
	});
}

let createdCache: { at: number; value: string } | null = null;
const CREATED_TTL_MS = 10 * 60 * 1000;

export interface Tenant0Options {
	now?: () => number;
	requestId?: string;
}

export class Tenant0Api {
	readonly #cfg: Tenant0Config;
	readonly #storage: StorageClient;
	readonly #now: () => number;
	readonly #requestId?: string;
	#keys: ReturnType<StorageClient['listKeys']> | null = null;
	#ownKey: ReturnType<StorageClient['findKey']> | null = null;
	#usage: ReturnType<StorageClient['usage']> | null = null;
	#own: Promise<{ name: string; created: string }[]> | null = null;

	constructor(cfg: Tenant0Config, storage: StorageClient, options: Tenant0Options = {}) {
		this.#cfg = cfg;
		this.#storage = storage;
		this.#now = options.now ?? Date.now;
		this.#requestId = options.requestId;
	}

	get consoleKeyId(): string {
		return this.#cfg.storage.keyId;
	}

	#readKeys() {
		return (this.#keys ??= this.#storage.listKeys());
	}

	usage() {
		return (this.#usage ??= this.#storage.usage());
	}

	/** Whether the page cap left out the counts of some buckets, or of the one named. */
	async countsCapped(bucket?: string): Promise<boolean> {
		const { capped, buckets } = await this.usage();
		return capped && !buckets.some((b) => b.name === bucket);
	}

	connected() {
		return (this.#own ??= this.#storage.listBuckets());
	}

	forget() {
		this.#keys = null;
		this.#ownKey = null;
		this.#usage = null;
		this.#own = null;
	}

	async consoleAccess(): Promise<Map<string, Perm>> {
		const { keys, capped } = await this.#readKeys();
		let own = keys.find((k) => k.access_key_id === this.consoleKeyId);
		if (!own && capped) own = await (this.#ownKey ??= this.#storage.findKey(this.consoleKeyId));
		return new Map((own?.grants ?? []).map((g) => [g.bucket, g.perm] as const));
	}

	fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const request = new Request(input, init);
		const requestId = `req_t0${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
		try {
			if (request.headers.get('authorization') !== `Bearer ${LOCAL_TOKEN}`)
				throw new HttpProblem('unauthenticated', 'The request has no valid API token.');
			const result = await this.#route(request);
			const headers = new Headers({ 'kofra-request-id': requestId });
			if (result.body === undefined) return new Response(null, { status: result.status, headers });
			headers.set('content-type', 'application/json');
			return new Response(JSON.stringify(result.body), { status: result.status, headers });
		} catch (err) {
			const p = mapStorage(err);
			if (p.code === 'internal_error')
				console.log(
					JSON.stringify({
						event: 'tenant0-error',
						requestId: this.#requestId ?? requestId,
						problemId: requestId,
						status: err instanceof StorageError ? err.status : undefined
					} satisfies LogEvent)
				);
			return problemResponse(p, requestId);
		}
	};

	async #route(request: Request): Promise<{ status: number; body?: unknown }> {
		const url = new URL(request.url);
		const q = url.searchParams;
		const path = url.pathname;
		const m = request.method;
		const wrong = (allow: string) =>
			new HttpProblem('method_not_allowed', 'That method is not allowed here.', undefined, allow);

		if (path === '/v1/account') {
			if (m === 'GET') return { status: 200, body: await this.#account() };
			if (m === 'DELETE')
				throw new HttpProblem(
					'role_forbidden',
					'This workspace cannot be deleted from the console.'
				);
			throw wrong('GET, DELETE');
		}
		if (path === '/v1/account/deletion/cancel') {
			if (m !== 'POST') throw wrong('POST');
			throw new HttpProblem('deletion_not_requested', 'No deletion has been requested.');
		}
		if (path === '/v1/buckets') {
			if (m === 'GET') {
				only(q, ['limit', 'cursor']);
				return { status: 200, body: page(await this.#buckets(), q) };
			}
			if (m === 'POST')
				return { status: 201, body: await this.#createBucket(await jsonBody(request)) };
			throw wrong('GET, POST');
		}
		const bucketPath = /^\/v1\/buckets\/([^/]+)$/.exec(path);
		if (bucketPath) {
			const name = decodeURIComponent(bucketPath[1]!);
			if (m === 'GET') {
				only(q, []);
				return { status: 200, body: await this.#bucket(name) };
			}
			if (m === 'DELETE') {
				only(q, ['dry_run']);
				return this.#deleteBucket(name, dryRun(q));
			}
			throw wrong('GET, DELETE');
		}
		if (path === '/v1/keys') {
			if (m === 'GET') {
				only(q, ['limit', 'cursor']);
				const { keys, capped } = await this.#keyList();
				return { status: 200, body: page(keys, q, capped) };
			}
			if (m === 'POST')
				return { status: 201, body: await this.#createKey(await jsonBody(request)) };
			throw wrong('GET, POST');
		}
		const keyPath = /^\/v1\/keys\/([^/]+)$/.exec(path);
		if (keyPath) {
			const id = decodeURIComponent(keyPath[1]!);
			if (m === 'PATCH')
				return { status: 200, body: await this.#updateKey(id, await jsonBody(request)) };
			if (m === 'DELETE') {
				only(q, ['dry_run']);
				return this.#revokeKey(id, dryRun(q));
			}
			throw wrong('PATCH, DELETE');
		}
		if (path === '/v1/usage') {
			if (m !== 'GET') throw wrong('GET');
			return { status: 200, body: await this.#usageNow() };
		}
		if (path === '/v1/usage/days') {
			if (m !== 'GET') throw wrong('GET');
			only(q, ['after', 'limit', 'cursor']);
			limitOf(q);
			return { status: 200, body: { data: [], next_cursor: null } };
		}
		if (path === '/v1/usage/buckets') {
			if (m !== 'GET') throw wrong('GET');
			only(q, ['limit', 'cursor']);
			const { buckets } = await this.usage();
			const asOf = iso(this.#now());
			const all = buckets
				.map((b) => ({
					bucket: b.name,
					stored_bytes: Math.max(0, b.live_bytes),
					object_count: Math.max(0, b.live_objects),
					as_of: asOf
				}))
				.sort((a, b) => a.bucket.localeCompare(b.bucket));
			return { status: 200, body: page(all, q) };
		}
		if (path === '/v1/events') {
			if (m !== 'GET') throw wrong('GET');
			only(q, ['limit', 'cursor']);
			limitOf(q);
			return { status: 200, body: { data: [], next_cursor: q.get('cursor') ?? 'c0' } };
		}
		if (path === '/v1/objects/presign') {
			if (m !== 'POST') throw wrong('POST');
			return { status: 200, body: await this.#presign(await jsonBody(request)) };
		}
		throw new HttpProblem('not_found', 'There is nothing at this address.');
	}

	async #account(): Promise<S['Account']> {
		return {
			id: WORKSPACE_ID,
			state: 'active',
			access: 'full',
			s3_endpoint: `https://${this.#cfg.storage.host}`,
			limits: {
				storage_bytes: null,
				upload_24h_bytes: null,
				download_allowance_bytes: null,
				active_keys: 1000
			},
			suspension: null,
			deletion: null,
			created_at: await this.#createdAt()
		};
	}

	async #createdAt(): Promise<string> {
		const now = this.#now();
		if (createdCache && now - createdCache.at < CREATED_TTL_MS) return createdCache.value;
		let value = iso(now);
		try {
			const times = (await this.connected())
				.map((b) => Date.parse(b.created))
				.filter((t) => Number.isFinite(t));
			if (times.length) value = iso(Math.min(...times));
		} catch {
			return value;
		}
		createdCache = { at: now, value };
		return value;
	}

	async #buckets(): Promise<S['Bucket'][]> {
		const [own, usage] = await Promise.all([this.connected(), this.usage()]);
		const counts = new Map(usage.buckets.map((b) => [b.name, b] as const));
		return own
			.filter((b) => BUCKET_NAME.test(b.name))
			.map((b) => {
				const c = counts.get(b.name);
				const t = Date.parse(b.created);
				return {
					name: b.name,
					created_at: iso(Number.isFinite(t) ? t : 0),
					stored_bytes: Math.max(0, c?.live_bytes ?? 0),
					object_count: Math.max(0, c?.live_objects ?? 0)
				};
			})
			.sort((a, b) => a.name.localeCompare(b.name));
	}

	async #bucket(name: string): Promise<S['Bucket']> {
		const found = BUCKET_NAME.test(name)
			? (await this.#buckets()).find((b) => b.name === name)
			: undefined;
		if (!found) throw new HttpProblem('bucket_not_found', `There is no bucket "${name}".`);
		return found;
	}

	async #createBucket(body: Record<string, unknown>): Promise<S['Bucket']> {
		known(body, ['name']);
		const name = body.name;
		if (typeof name !== 'string' || !BUCKET_NAME.test(name))
			throw new HttpProblem(
				'invalid_bucket_name',
				'Use 3 to 63 lowercase letters, digits or hyphens.',
				[{ pointer: '/name', code: 'invalid', detail: 'Not a bucket name.' }]
			);
		try {
			await this.#storage.createBucket(name);
		} catch (err) {
			throw mapStorage(err, { bucket: name });
		}
		try {
			await this.#storage.grant(this.consoleKeyId, name, 'rw');
		} catch {
			throw new HttpProblem(
				'service_unavailable',
				`The bucket "${name}" was created, but the console could not open it yet. Open it at /buckets/${name}/connect.`
			);
		}
		this.forget();
		return { name, created_at: iso(this.#now()), stored_bytes: 0, object_count: 0 };
	}

	async #deletable(name: string): Promise<{ keys: number; capped: boolean }> {
		if (!BUCKET_NAME.test(name))
			throw new HttpProblem('bucket_not_found', `There is no bucket "${name}".`);
		if (this.#cfg.protectedBuckets.includes(name))
			throw new HttpProblem(
				'role_forbidden',
				`The bucket "${name}" is protected: the console never deletes it.`
			);
		await this.#bucket(name);
		const notEmpty = (why: string) =>
			new HttpProblem('bucket_not_empty', `The bucket "${name}" ${why}.`);
		const counted = (await this.usage()).buckets.find((b) => b.name === name);
		if (counted && counted.live_objects > 0) throw notEmpty('still holds files');
		try {
			const first = await this.#storage.list(name, { delimiter: '', maxKeys: 1 });
			if (first.files.length > 0 || first.folders.length > 0) throw notEmpty('still holds files');
			if (await this.#storage.hasOpenUploads(name)) throw notEmpty('has an unfinished upload');
		} catch (err) {
			throw mapStorage(err, { bucket: name });
		}
		const { keys, capped } = await this.#readKeys();
		const using = keys.filter(
			(k) => k.access_key_id !== this.consoleKeyId && k.grants.some((g) => g.bucket === name)
		).length;
		return { keys: using, capped };
	}

	async #deleteBucket(name: string, dry: boolean): Promise<{ status: number; body?: unknown }> {
		const { keys, capped } = await this.#deletable(name);
		const losing = capped
			? ' If it is deleted, access keys may lose access to it: there are too many to count.'
			: keys
				? ` If it is deleted, ${keys} access key${keys === 1 ? ' loses' : 's lose'} access to it.`
				: '';
		if (dry)
			return {
				status: 200,
				body: {
					dry_run: true,
					operation: 'buckets.delete',
					summary: `Deletes the bucket ${name}, unless it has ever held a file or an upload, finished or not. Storage keeps such a bucket, and this preview cannot tell if this is one.${losing}`,
					reversible: false,
					effects: [{ resource: 'bucket', id: name, change: 'delete' }],
					totals: { buckets: 1, objects: 0, stored_bytes: 0, keys: capped ? 0 : keys }
				} satisfies S['Plan']
			};
		try {
			await this.#storage.deleteBucket(name);
		} catch (err) {
			throw mapStorage(err, { bucket: name });
		}
		this.forget();
		return { status: 204 };
	}

	#toKey(k: KeySummary): S['AccessKey'] {
		return {
			id: k.access_key_id,
			name: null,
			grants: k.grants
				.filter((g) => BUCKET_NAME.test(g.bucket))
				.map((g) => ({ bucket: g.bucket, access: fromPerm(g.perm) })),
			created_at: iso(k.created_at),
			last_used_at: null
		};
	}

	async #keyList(): Promise<{ keys: S['AccessKey'][]; capped: boolean }> {
		const { keys, capped } = await this.#readKeys();
		return {
			keys: keys
				.filter((k) => k.status === 'active' && KEY_ID.test(k.access_key_id))
				.map((k) => this.#toKey(k))
				.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)),
			capped
		};
	}

	async #createKey(body: Record<string, unknown>): Promise<S['AccessKeyCreated']> {
		known(body, ['name', 'grants']);
		if (
			body.name !== undefined &&
			body.name !== null &&
			(typeof body.name !== 'string' || body.name.length > 64)
		)
			throw invalid('/name', 'name is up to 64 characters.');
		const grants = grantsOf(body.grants);
		const read = grants.filter((g) => g.access === 'read').map((g) => g.bucket);
		const write = grants.filter((g) => g.access === 'read_write').map((g) => g.bucket);
		// One permission per create call: make the key with the larger set, then grant the other
		// buckets (each a bucket the key does not have yet, so nothing is narrowed). Fewer calls
		// keep the request inside the platform's limit on calls to another Worker (32).
		const [first, firstPerm, rest, restPerm] =
			read.length >= write.length
				? [read, 'ro' as const, write, 'rw' as const]
				: [write, 'rw' as const, read, 'ro' as const];
		let created: { access_key_id: string; secret: string };
		try {
			created = await this.#storage.createKey(first, firstPerm);
		} catch (err) {
			throw mapStorage(err, { bucket: first.length === 1 ? first[0] : first.join(', ') });
		}
		for (const bucket of rest) {
			try {
				await this.#storage.grant(created.access_key_id, bucket, restPerm);
			} catch (err) {
				try {
					await this.#storage.revokeKey(created.access_key_id);
				} catch {}
				throw mapStorage(err, { bucket });
			}
		}
		this.forget();
		return {
			id: created.access_key_id,
			name: null,
			grants: grants.map((g) => ({ bucket: g.bucket, access: g.access })),
			created_at: iso(this.#now()),
			last_used_at: null,
			secret_access_key: created.secret,
			s3_endpoint: `https://${this.#cfg.storage.host}`
		};
	}

	async #findKey(id: string): Promise<KeySummary> {
		const missing = new HttpProblem('key_not_found', `There is no access key "${id}".`);
		if (!KEY_ID.test(id)) throw missing;
		const { keys, capped } = await this.#readKeys();
		const k = keys.find((x) => x.access_key_id === id);
		if (!k && capped)
			throw new HttpProblem(
				'internal_error',
				`This workspace has more access keys than the console can read, and it did not find the access key "${id}". It may already be revoked.`
			);
		if (!k) throw missing;
		return k;
	}

	async #updateKey(id: string, body: Record<string, unknown>): Promise<S['AccessKey']> {
		known(body, ['name', 'grants']);
		if (Object.keys(body).length === 0) throw invalid('', 'Give name or grants.');
		await this.#findKey(id);
		if (body.grants !== undefined) {
			for (const g of grantsOf(body.grants)) {
				try {
					await this.#storage.grant(id, g.bucket, toPerm(g.access)!);
				} catch (err) {
					throw mapStorage(err, { bucket: g.bucket, key: id });
				}
			}
			this.forget();
		}
		return this.#toKey(await this.#findKey(id));
	}

	async #revokeKey(id: string, dry: boolean): Promise<{ status: number; body?: unknown }> {
		if (id === this.consoleKeyId)
			throw new HttpProblem(
				'role_forbidden',
				'This is the key the console itself uses, so it cannot be revoked here.'
			);
		await this.#findKey(id);
		if (dry)
			return {
				status: 200,
				body: {
					dry_run: true,
					operation: 'keys.revoke',
					summary: `Revoke the access key ${id}. Tools that use it stop working at once.`,
					reversible: false,
					effects: [{ resource: 'key', id, change: 'revoke' }],
					totals: { buckets: 0, objects: 0, stored_bytes: 0, keys: 1 }
				} satisfies S['Plan']
			};
		try {
			await this.#storage.revokeKey(id);
		} catch (err) {
			throw mapStorage(err, { key: id });
		}
		this.forget();
		return { status: 204 };
	}

	async #usageNow(): Promise<S['Usage']> {
		const { buckets } = await this.usage();
		const now = this.#now();
		const day = new Date(now);
		const periodStart = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1);
		return {
			as_of: iso(now),
			stored_bytes: buckets.reduce((n, b) => n + Math.max(0, b.live_bytes), 0),
			object_count: buckets.reduce((n, b) => n + Math.max(0, b.live_objects), 0),
			storage_limit_bytes: null,
			over_limit: null,
			upload_24h: {
				limit_bytes: null,
				used_bytes: 0,
				remaining_bytes: null,
				resets_at: iso(now + 86_400_000)
			},
			downloads: {
				period_start: iso(periodStart),
				allowance_bytes: null,
				used_bytes: 0,
				over_bytes: 0
			},
			open_uploads: { count: 0, limit: 0 }
		};
	}

	async #presign(body: Record<string, unknown>): Promise<S['PresignedUrl']> {
		known(body, ['bucket', 'key', 'method', 'expires_in_seconds']);
		const { bucket, key, method } = body;
		const expires = body.expires_in_seconds ?? PRESIGN_MAX;
		if (typeof bucket !== 'string' || !BUCKET_NAME.test(bucket))
			throw invalid('/bucket', 'Not a bucket name.');
		if (typeof key !== 'string' || key.length < 1 || key.length > 1024)
			throw invalid('/key', 'key is 1 to 1024 characters.');
		if (method !== 'GET') throw invalid('/method', 'Only GET is offered.');
		if (
			typeof expires !== 'number' ||
			!Number.isInteger(expires) ||
			expires < 1 ||
			expires > PRESIGN_MAX
		)
			throw invalid('/expires_in_seconds', 'expires_in_seconds is 1 to 900.');
		await this.#bucket(bucket);
		let head;
		try {
			head = await this.#storage.head(bucket, key);
		} catch (err) {
			throw mapStorage(err, { bucket });
		}
		if (!head) throw new HttpProblem('not_found', 'There is no such file.');
		const url = await this.#storage.presignGet(bucket, key, expires);
		return { method: 'GET', url, expires_at: iso(this.#now() + expires * 1000) };
	}
}
