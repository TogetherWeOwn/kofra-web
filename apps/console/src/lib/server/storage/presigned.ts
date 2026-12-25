import { KofraError, type Kofra } from '@kofra/api';
import { describe } from '../api.js';
import type { Upstream } from '../config.js';
import { FileError } from '../files.js';
import type { ObjectStore } from '../stored-files.js';
import { completion, completionXml, failure, sized, StorageError, type Listing } from './client.js';
import { blocks, escapeXml, text } from './xml.js';

const LINK_SECONDS = 900;
const CALL_TIMEOUT_MS = 20_000;
/** A completion or a delete of many files can take longer than an ordinary call. */
const LONG_CALL_TIMEOUT_MS = 100_000;

type WriteOp =
	| 'put'
	| 'multipart_create'
	| 'multipart_part'
	| 'multipart_complete'
	| 'multipart_abort'
	| 'delete_objects';
interface Write {
	op: WriteOp;
	bucket: string;
	key?: string;
	upload_id?: string;
	part_number?: number;
}

/** The API's own words are kept: it says why a role or a read-only workspace is refused. */
function apiFailure(err: unknown): never {
	if (err instanceof KofraError) {
		const { message, hint } = describe(err);
		throw new FileError(err.status, message, hint);
	}
	throw err;
}

export type PresignedStore = ReturnType<typeof createPresignedStore>;

/**
 * Object storage through links the API signs for one request each. The API checks the
 * workspace, the bucket and the role every time; a link is used here at once and is never sent
 * to the browser.
 */
export function createPresignedStore(api: Kofra, outbound: Upstream | null) {
	async function send(
		url: string,
		init: RequestInit & { duplex?: string },
		timeoutMs?: number
	): Promise<Response> {
		if (!outbound) throw new FileError(503, 'Files are not available in this workspace yet.');
		const request = new Request(url, { ...init, redirect: 'manual' });
		return timeoutMs !== undefined && outbound.fetchWithTimeout
			? outbound.fetchWithTimeout(request, timeoutMs)
			: outbound.fetch(request);
	}

	async function write(
		body: Write,
		init: { headers?: Record<string, string>; body?: BodyInit },
		timeoutMs?: number
	): Promise<Response> {
		let link: { method: string; url: string };
		try {
			link = (await api.core.call(
				'POST',
				'/v1/objects/presign-write',
				{ body: { ...body, expires_in_seconds: LINK_SECONDS } },
				[],
				[]
			)) as typeof link;
		} catch (err) {
			apiFailure(err);
		}
		const streamed = init.body instanceof ReadableStream ? { duplex: 'half' } : {};
		const res = await send(link.url, { method: link.method, ...init, ...streamed }, timeoutMs);
		if (!res.ok) throw await failure(res);
		return res;
	}

	return {
		async list(
			bucket: string,
			opts: { prefix?: string; delimiter?: string; token?: string; maxKeys?: number } = {}
		): Promise<Listing> {
			let page;
			try {
				page = (await api.core.call(
					'GET',
					'/v1/buckets/{bucket}/objects',
					{
						bucket,
						limit: opts.maxKeys,
						delimiter: opts.delimiter || undefined,
						prefix: opts.prefix || undefined,
						cursor: opts.token
					},
					['bucket'],
					['delimiter', 'limit', 'prefix', 'cursor']
				)) as {
					data: { key: string; size_bytes: number; last_modified_at: string }[];
					prefixes: string[];
					next_cursor: string | null;
				};
			} catch (err) {
				if (err instanceof KofraError && err.status === 400)
					throw new FileError(400, 'That folder or page link is not valid.');
				apiFailure(err);
			}
			return {
				folders: page.prefixes,
				files: page.data.map((f) => ({
					key: f.key,
					size: f.size_bytes,
					modified: f.last_modified_at,
					// The list has no ETag: when a file was stored and its size stand in for its version.
					etag: `${f.last_modified_at} ${f.size_bytes}`
				})),
				next: page.next_cursor
			};
		},

		/** `range` and `if-range` may be sent; anything else would have to be part of the signature. */
		async get(bucket: string, key: string, headers: Record<string, string>): Promise<Response> {
			let url: string;
			try {
				url = (
					await api.objects.presign({
						body: { bucket, key, method: 'GET', expires_in_seconds: LINK_SECONDS }
					})
				).url;
			} catch (err) {
				apiFailure(err);
			}
			return send(url, { headers });
		},

		async putNew(
			bucket: string,
			key: string,
			body: ReadableStream<Uint8Array>,
			length: number,
			contentType: string
		) {
			const res = await write(
				{ op: 'put', bucket, key },
				{
					headers: { 'content-type': contentType, 'if-none-match': '*' },
					body: sized(body, length)
				}
			);
			return { etag: res.headers.get('etag') ?? '' };
		},

		async createUpload(bucket: string, key: string, contentType: string): Promise<string> {
			const res = await write(
				{ op: 'multipart_create', bucket, key },
				{ headers: { 'content-type': contentType } },
				CALL_TIMEOUT_MS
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
			const res = await write(
				{ op: 'multipart_part', bucket, key, upload_id: uploadId, part_number: part },
				{ body: sized(body, length) }
			);
			return { etag: res.headers.get('etag') ?? '' };
		},

		async completeUpload(
			bucket: string,
			key: string,
			uploadId: string,
			parts: { part: number; etag: string }[]
		) {
			const res = await write(
				{ op: 'multipart_complete', bucket, key, upload_id: uploadId },
				{
					headers: { 'content-type': 'application/xml', 'if-none-match': '*' },
					body: completionXml(parts)
				},
				LONG_CALL_TIMEOUT_MS
			);
			return completion(await res.text());
		},

		async abortUpload(bucket: string, key: string, uploadId: string) {
			await write({ op: 'multipart_abort', bucket, key, upload_id: uploadId }, {}, CALL_TIMEOUT_MS);
		},

		/** Deletes the files whatever their version is, and returns the keys that were refused. */
		async deleteObjects(bucket: string, keys: string[]): Promise<Set<string>> {
			const body = new TextEncoder().encode(
				'<Delete><Quiet>true</Quiet>' +
					keys.map((k) => `<Object><Key>${escapeXml(k)}</Key></Object>`).join('') +
					'</Delete>'
			);
			// Storage requires this checksum on the request; the Workers runtime offers MD5 for it.
			const md5 = new Uint8Array(await crypto.subtle.digest('MD5', body));
			const res = await write(
				{ op: 'delete_objects', bucket },
				{
					headers: {
						'content-type': 'application/xml',
						'content-md5': btoa(String.fromCharCode(...md5))
					},
					body
				},
				LONG_CALL_TIMEOUT_MS
			);
			const xml = await res.text();
			// The answer can start as a 200 and still end in an error.
			if (!/<DeleteResult[\s/>]/.test(xml))
				throw new StorageError(500, text(xml, 'Code') ?? 'InternalError');
			return new Set(blocks(xml, 'Error').map((e) => text(e, 'Key') ?? ''));
		}
	} satisfies ObjectStore & Record<string, unknown>;
}
