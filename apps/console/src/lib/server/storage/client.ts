import type { Tenant0Config } from '../config.js';
import { FileError } from '../files.js';
import {
	EMPTY_SHA256,
	UNSIGNED_PAYLOAD,
	encodeKey,
	presignQuery,
	queryString,
	sha256Base64,
	sha256Hex,
	signHeaders,
	type Query
} from './sigv4.js';
import { blocks, escapeXml, strip, text } from './xml.js';

export class StorageError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message = ''
	) {
		super(message || code);
		this.name = 'StorageError';
	}
}

export type Perm = 'ro' | 'rw';

export interface KeySummary {
	access_key_id: string;
	status: string;
	created_at: number;
	grants: { bucket: string; perm: Perm }[];
}

export interface BucketCount {
	bucket_id: string;
	name: string;
	live_objects: number;
	live_bytes: number;
}

export interface Listing {
	folders: string[];
	files: { key: string; size: number; modified: string; etag: string }[];
	next: string | null;
}

export interface Head {
	size: number;
	etag: string;
	contentType: string;
	generation: string | null;
	modified: string;
}

const CALL_TIMEOUT_MS = 20_000;
const MAX_PAGES = 20;

export async function failure(res: Response): Promise<StorageError> {
	let body = '';
	try {
		body = await res.text();
	} catch {}
	let code = text(body, 'Code');
	let message = text(body, 'Message');
	if (!code) {
		try {
			const j = JSON.parse(body) as { error?: unknown; message?: unknown };
			if (typeof j.error === 'string') code = j.error;
			if (typeof j.message === 'string') message = j.message;
		} catch {}
	}
	return new StorageError(res.status, code ?? `HTTP${res.status}`, message ?? '');
}

const urlDecode = (s: string | undefined, encoded: boolean) => {
	if (s === undefined || !encoded) return s ?? '';
	try {
		return decodeURIComponent(s.replace(/\+/g, '%20'));
	} catch {
		return s;
	}
};

function keyPath(id: string): string {
	if (!/^[A-Z0-9]{16,128}$/.test(id)) throw new StorageError(404, 'NoSuchAccessKey');
	return id;
}

/** FixedLengthStream makes fetch send Content-Length rather than a chunked body. */
export function sized(
	body: ReadableStream<Uint8Array>,
	length: number
): ReadableStream<Uint8Array> {
	const Fixed = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream })
		.FixedLengthStream;
	if (!Fixed) return body;
	const fixed = new Fixed(length);
	void body.pipeTo(fixed.writable).catch(() => {});
	return fixed.readable as ReadableStream<Uint8Array>;
}

export function completionXml(parts: { part: number; etag: string }[]): string {
	return (
		'<CompleteMultipartUpload>' +
		parts
			.map(
				(p) => `<Part><PartNumber>${p.part}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`
			)
			.join('') +
		'</CompleteMultipartUpload>'
	);
}

/** A completion can fail inside a 200 answer. */
export function completion(xml: string): { etag: string } {
	if (blocks(xml, 'Error').length)
		throw new StorageError(500, text(xml, 'Code') ?? 'InternalError', text(xml, 'Message'));
	return { etag: text(xml, 'ETag') ?? '' };
}

/** Names the version of the file that storage read for a GET or HEAD. Older storage sends none. */
const GENERATION_HEADER = 'x-kofra-generation';

export function generationOf(headers: Headers): string | null {
	const id = headers.get(GENERATION_HEADER) ?? '';
	return GENERATION.test(id) ? id : null;
}
const GENERATION = /^[\w-]{1,128}$/;

export const noVersions = () =>
	new FileError(
		501,
		'Storage cannot yet tell one version of a file from another, so nothing was deleted or moved.',
		'Uploads, downloads and copies work. Delete or move the file with an S3 tool.'
	);

export interface VersionedDelete {
	key: string;
	generation: string;
	/** Only while the file that this finished upload stored is still in its place. */
	whileCopied?: { bucket: string; key: string; uploadId: string };
}
/** What became of a file in a delete; `unknown` when storage did not say. */
export type Deletion = 'deleted' | 'changed' | 'gone' | 'copy-gone' | 'unknown';
const REFUSALS = new Map<string | undefined, Deletion>([
	['DestinationChanged', 'copy-gone'],
	['NoSuchKey', 'gone'],
	['PreconditionFailed', 'changed']
]);

/**
 * Deletes exactly the versions given. Storage checks each one in the step that deletes it, or
 * refuses the whole request. `send` posts the DeleteObjects document and returns the answer.
 */
export async function deleteVersions(
	items: VersionedDelete[],
	send: (body: string) => Promise<string>
): Promise<Map<string, Deletion>> {
	if (items.some((i) => !GENERATION.test(i.generation))) throw noVersions();
	const objects = items.map(({ key, generation, whileCopied: copy }) => {
		const condition = copy
			? `<WhileCopied><Bucket>${escapeXml(copy.bucket)}</Bucket><Key>${escapeXml(copy.key)}</Key><UploadId>${escapeXml(copy.uploadId)}</UploadId></WhileCopied>`
			: '';
		return `<Object><Key>${escapeXml(key)}</Key><Generation>${generation}</Generation>${condition}</Object>`;
	});
	const result = new Map<string, Deletion>(items.map((i) => [i.key, 'unknown']));
	let xml: string;
	try {
		xml = await send(`<Delete><Quiet>false</Quiet>${objects.join('')}</Delete>`);
	} catch (err) {
		// Storage without version ids does not know the fields, and refuses before any delete.
		if (err instanceof StorageError && (err.status === 501 || err.code === 'InvalidRequest'))
			throw noVersions();
		if (err instanceof FileError || (err instanceof StorageError && err.status < 500)) throw err;
		// Storage may have deleted the files before its answer was lost.
		return result;
	}
	const report = (entry: string, deletion: Deletion) => {
		const key = text(entry, 'Key');
		if (key !== undefined && result.has(key)) result.set(key, deletion);
	};
	for (const entry of blocks(xml, 'Deleted')) report(entry, 'deleted');
	// Any other code leaves open whether the file was deleted.
	for (const entry of blocks(xml, 'Error'))
		report(entry, REFUSALS.get(text(entry, 'Code')) ?? 'unknown');
	return result;
}

export type StorageClient = ReturnType<typeof createStorageClient>;

export function createStorageClient(cfg: Tenant0Config['storage'], now: () => number = Date.now) {
	const creds = { accessKeyId: cfg.keyId, secretAccessKey: cfg.secret, region: cfg.region };
	const base = cfg.origin ?? `https://${cfg.host}`;
	const publicBase = cfg.origin ? `http://${cfg.host}` : `https://${cfg.host}`;

	function target(bucket?: string, key?: string): string {
		let path = '/';
		if (bucket !== undefined && !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))
			throw new StorageError(404, 'NoSuchBucket');
		if (bucket) path += bucket;
		if (key !== undefined) path += '/' + encodeKey(key);
		return path;
	}

	/**
	 * The URL parser must not change the path (dot segments, for one), or the request would go
	 * somewhere other than what was checked and signed.
	 */
	function checkedUrl(root: string, path: string, query: Query): string {
		const url = `${root}${path}${queryString(query)}`;
		if (new URL(url).pathname !== path)
			throw new StorageError(400, 'InvalidKey', 'The name does not map to a path.');
		return url;
	}

	function fetchWithTimeout(request: Request): Promise<Response> {
		const { upstream } = cfg;
		// An AbortSignal cannot cross RPC: deployed bindings make it after the call.
		if (upstream.fetchWithTimeout) return upstream.fetchWithTimeout(request, CALL_TIMEOUT_MS);
		return upstream.fetch(new Request(request, { signal: AbortSignal.timeout(CALL_TIMEOUT_MS) }));
	}

	async function s3(args: {
		method: string;
		bucket?: string;
		key?: string;
		query?: Query;
		headers?: Record<string, string>;
		body?: BodyInit;
		payloadHash?: string;
		stream?: boolean;
	}): Promise<Response> {
		const { method, bucket, key, query = [], headers = {}, body } = args;
		const path = target(bucket, key);
		const url = checkedUrl(base, path, query);
		const payloadHash = args.payloadHash ?? (body === undefined ? EMPTY_SHA256 : UNSIGNED_PAYLOAD);
		const signed = await signHeaders(creds, {
			method,
			host: cfg.host,
			path,
			query,
			headers,
			payloadHash,
			now: now()
		});
		const init: RequestInit & { duplex?: string } = { method, headers: signed };
		if (body !== undefined) {
			init.body = body;
			if (body instanceof ReadableStream) init.duplex = 'half';
		}
		const request = new Request(url, init);
		return args.stream ? cfg.upstream.fetch(request) : fetchWithTimeout(request);
	}

	async function ok(res: Response): Promise<Response> {
		if (!res.ok) throw await failure(res);
		return res;
	}

	async function admin<T>(
		method: string,
		path: string,
		json?: unknown,
		query: Query = []
	): Promise<T | null> {
		const headers: Record<string, string> = {
			authorization: `Bearer ${cfg.adminToken}`,
			host: cfg.host
		};
		let body: string | undefined;
		if (json !== undefined) {
			body = JSON.stringify(json);
			headers['content-type'] = 'application/json';
		}
		const url = checkedUrl(base, `/_admin${path}`, query);
		const res = await fetchWithTimeout(new Request(url, { method, headers, body }));
		if (!res.ok) throw await failure(res);
		return res.status === 204 ? null : ((await res.json()) as T);
	}

	async function xmlBody(xml: string) {
		const bytes = new TextEncoder().encode(xml);
		return {
			body: bytes,
			payloadHash: await sha256Hex(bytes),
			checksum: await sha256Base64(bytes)
		};
	}

	return {
		async listBuckets(): Promise<{ name: string; created: string }[]> {
			const xml = await (await ok(await s3({ method: 'GET' }))).text();
			return blocks(xml, 'Bucket').map((b) => ({
				name: text(b, 'Name') ?? '',
				created: text(b, 'CreationDate') ?? ''
			}));
		},

		async list(
			bucket: string,
			opts: { prefix?: string; delimiter?: string; token?: string; maxKeys?: number } = {}
		): Promise<Listing> {
			const query: Query = [
				['list-type', '2'],
				['encoding-type', 'url'],
				['max-keys', String(opts.maxKeys ?? 200)],
				['prefix', opts.prefix ?? '']
			];
			if (opts.delimiter !== '') query.push(['delimiter', opts.delimiter ?? '/']);
			if (opts.token) query.push(['continuation-token', opts.token]);
			const xml = await (await ok(await s3({ method: 'GET', bucket, query }))).text();
			const encoded = text(xml, 'EncodingType') === 'url';
			const folders = blocks(xml, 'CommonPrefixes').map((b) =>
				urlDecode(text(b, 'Prefix'), encoded)
			);
			const files = blocks(xml, 'Contents').map((b) => ({
				key: urlDecode(text(b, 'Key'), encoded),
				size: Number(text(b, 'Size') ?? 0),
				modified: text(b, 'LastModified') ?? '',
				etag: text(b, 'ETag') ?? ''
			}));
			const top = strip(strip(xml, 'Contents'), 'CommonPrefixes');
			const truncated = text(top, 'IsTruncated') === 'true';
			return {
				folders,
				files,
				next: truncated ? (text(top, 'NextContinuationToken') ?? null) : null
			};
		},

		async head(bucket: string, key: string): Promise<Head | null> {
			const res = await s3({ method: 'HEAD', bucket, key });
			if (res.status === 404) return null;
			if (!res.ok) throw new StorageError(res.status, `HTTP${res.status}`);
			const h = res.headers;
			return {
				size: Number(h.get('content-length') ?? 0),
				etag: h.get('etag') ?? '',
				contentType: h.get('content-type') ?? '',
				generation: generationOf(h),
				modified: h.get('last-modified') ?? ''
			};
		},

		async putNew(
			bucket: string,
			key: string,
			body: ReadableStream<Uint8Array>,
			length: number,
			contentType: string
		) {
			const headers: Record<string, string> = { 'content-type': contentType, 'if-none-match': '*' };
			const res = await ok(
				await s3({ method: 'PUT', bucket, key, headers, body: sized(body, length), stream: true })
			);
			return { etag: res.headers.get('etag') ?? '' };
		},

		async createUpload(bucket: string, key: string, contentType: string): Promise<string> {
			const res = await ok(
				await s3({
					method: 'POST',
					bucket,
					key,
					query: [['uploads', '']],
					headers: { 'content-type': contentType }
				})
			);
			const id = text(await res.text(), 'UploadId');
			if (!id) throw new StorageError(502, 'NoUploadId');
			return id;
		},

		async uploadPart(
			bucket: string,
			key: string,
			uploadId: string,
			part: number,
			body: ReadableStream<Uint8Array>,
			length: number
		) {
			const query: Query = [
				['partNumber', String(part)],
				['uploadId', uploadId]
			];
			const res = await ok(
				await s3({ method: 'PUT', bucket, key, query, body: sized(body, length), stream: true })
			);
			return { etag: res.headers.get('etag') ?? '' };
		},

		async completeUpload(
			bucket: string,
			key: string,
			uploadId: string,
			parts: { part: number; etag: string }[]
		) {
			const b = await xmlBody(completionXml(parts));
			const res = await ok(
				await s3({
					method: 'POST',
					bucket,
					key,
					query: [['uploadId', uploadId]],
					headers: { 'content-type': 'application/xml', 'if-none-match': '*' },
					body: b.body,
					payloadHash: b.payloadHash,
					stream: true
				})
			);
			return completion(await res.text());
		},

		async abortUpload(bucket: string, key: string, uploadId: string) {
			await ok(await s3({ method: 'DELETE', bucket, key, query: [['uploadId', uploadId]] }));
		},

		async openUploads(
			bucket: string,
			maxPages = MAX_PAGES
		): Promise<{
			uploads: { key: string; uploadId: string; initiated: number }[];
			capped: boolean;
		}> {
			const uploads: { key: string; uploadId: string; initiated: number }[] = [];
			let marker: [string, string] | null = null;
			for (let i = 0; i < maxPages; i++) {
				const query: Query = [
					['max-uploads', '1000'],
					['uploads', '']
				];
				if (marker) query.push(['key-marker', marker[0]], ['upload-id-marker', marker[1]]);
				const xml = await (await ok(await s3({ method: 'GET', bucket, query }))).text();
				for (const b of blocks(xml, 'Upload')) {
					const t = Date.parse(text(b, 'Initiated') ?? '');
					const u = {
						key: text(b, 'Key') ?? '',
						uploadId: text(b, 'UploadId') ?? '',
						initiated: Number.isFinite(t) ? t : Date.now()
					};
					if (u.key && u.uploadId) uploads.push(u);
				}
				const top = strip(xml, 'Upload');
				const nextKey = text(top, 'NextKeyMarker');
				if (text(top, 'IsTruncated') !== 'true' || !nextKey) return { uploads, capped: false };
				marker = [nextKey, text(top, 'NextUploadIdMarker') ?? ''];
			}
			return { uploads, capped: true };
		},

		async hasOpenUploads(bucket: string): Promise<boolean> {
			const xml = await (
				await ok(
					await s3({
						method: 'GET',
						bucket,
						query: [
							['max-uploads', '1'],
							['uploads', '']
						]
					})
				)
			).text();
			return blocks(xml, 'Upload').length > 0;
		},

		deleteVersions(bucket: string, items: VersionedDelete[]) {
			return deleteVersions(items, async (xml) => {
				const b = await xmlBody(xml);
				const res = await s3({
					method: 'POST',
					bucket,
					query: [['delete', '']],
					headers: { 'content-type': 'application/xml', 'x-amz-checksum-sha256': b.checksum },
					body: b.body,
					payloadHash: b.payloadHash,
					stream: true
				});
				return (await ok(res)).text();
			});
		},

		async presignGet(bucket: string, key: string, expiresIn: number): Promise<string> {
			const path = target(bucket, key);
			const q = await presignQuery(creds, {
				method: 'GET',
				host: cfg.host,
				path,
				expiresIn,
				now: now()
			});
			return checkedUrl(publicBase, path, q);
		},

		async listKeys(): Promise<{ keys: KeySummary[]; capped: boolean }> {
			const keys: KeySummary[] = [];
			let after = '';
			for (let i = 0; i < MAX_PAGES; i++) {
				const page = await admin<{ keys: KeySummary[]; next: string | null }>(
					'GET',
					'/keys',
					undefined,
					after ? [['after', after]] : []
				);
				keys.push(...(page?.keys ?? []));
				if (!page?.next || page.next === after) return { keys, capped: false };
				after = page.next;
			}
			return { keys, capped: true };
		},

		/** One key, wherever it is in the list, which is in id order and starts after `after`. */
		async findKey(id: string): Promise<KeySummary | undefined> {
			// At most 36 ids of this length sort between this start and the key: well within a page.
			const page = await admin<{ keys: KeySummary[] }>('GET', '/keys', undefined, [
				['after', id.slice(0, -1)]
			]);
			return page?.keys.find((k) => k.access_key_id === id);
		},

		async createKey(buckets: string[], perm: Perm) {
			const r = await admin<{ access_key_id: string; secret: string; perm: Perm }>(
				'POST',
				'/keys',
				{ buckets, perm }
			);
			if (!r) throw new StorageError(502, 'NoKey');
			return r;
		},

		async grant(keyId: string, bucket: string, perm: Perm) {
			await admin('POST', `/keys/${keyPath(keyId)}/grants`, { bucket, perm });
		},

		async revokeKey(keyId: string) {
			await admin('DELETE', `/keys/${keyPath(keyId)}`);
		},

		async createBucket(name: string) {
			// Created as real data: the console never makes a bucket that may be cleaned up.
			return admin<{ name: string; created_at: number }>('POST', '/buckets', {
				name,
				disposable: false
			});
		},

		/** S3 DeleteBucket, which the service accepts only with the admin token. */
		async deleteBucket(name: string) {
			const path = target(name);
			const res = await fetchWithTimeout(
				new Request(checkedUrl(base, path, []), {
					method: 'DELETE',
					headers: { authorization: `Bearer ${cfg.adminToken}`, host: cfg.host }
				})
			);
			if (!res.ok) throw await failure(res);
		},

		async usage(): Promise<{ seeded: boolean; capped: boolean; buckets: BucketCount[] }> {
			const buckets: BucketCount[] = [];
			let seeded = true;
			let after = '';
			for (let i = 0; i < MAX_PAGES; i++) {
				const page = await admin<{
					seeded: boolean;
					buckets: BucketCount[];
					next_after: string | null;
				}>('GET', '/usage/buckets', undefined, after ? [['after', after]] : []);
				if (!page) return { seeded, capped: false, buckets };
				seeded = seeded && page.seeded === true;
				buckets.push(...page.buckets);
				if (!page.next_after || page.next_after === after)
					return { seeded, capped: false, buckets };
				after = page.next_after;
			}
			return { seeded, capped: true, buckets };
		}
	};
}
