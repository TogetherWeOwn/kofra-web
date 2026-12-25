import { validKey, validPrefix } from '#lib/paths.js';
import {
	GiB,
	MAX_MULTIPART_BYTES,
	MiB,
	MULTIPART_PART_BYTES
} from '../../../../../packages/storage-policy/upload-limits.js';
import {
	FileError,
	MAX_DELETE,
	type ConsoleAccess,
	type DeleteConfirmation,
	type DeleteItem,
	type DeleteResult,
	type FileListing,
	type FileStore,
	type ListPage,
	type MultipartTarget,
	type PutTarget
} from './files.js';
import { noVersions, StorageError, type Deletion, type StorageClient } from './storage/client.js';
import { open, seal, type TokenKey } from './tokens.js';

/** What storage keeps exactly as it was sent. It need not be a media type. */
const CONTENT_TYPE = /^[\t -~]{0,1024}$/;
export const PART_SIZE = MULTIPART_PART_BYTES;
export const MAX_UPLOAD = MAX_MULTIPART_BYTES;
const PUT_TTL_S = 15 * 60;
export const MULTIPART_TTL_S = 12 * 3600;
export const CONFIRM_TTL_S = 30 * 60;
const PAGE = 200;
/** Not the name used before versions had an id: those confirmations are no longer good. */
const DELETE = 'delete-version';
/**
 * A valid version id that storage would only give at time zero with all random digits zero. A file
 * can be made to have it, so it is only ever sent with a new random key.
 */
const NO_VERSION = `g_${'0'.repeat(29)}`;

export const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const isoSeconds = (s: number) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');
/** A date the service wrote (RFC 1123 or ISO) as ISO, or "" when it is not a date. */
export const isoOrEmpty = (v: string) => {
	const t = Date.parse(v);
	return Number.isFinite(t) ? new Date(t).toISOString() : '';
};
export const lastSegment = (key: string) => key.slice(key.lastIndexOf('/', key.length - 2) + 1);

export interface UploadGrant extends Record<string, unknown> {
	b: string;
	k: string;
	s: number;
	t: string;
	u?: string;
	from?: CopySource;
}

/** Where the bytes of a copy come from, at the version the copy started with. */
export interface CopySource {
	b: string;
	k: string;
	e: string;
	/** A move: the version of the source that is deleted once the copy is stored. */
	erase?: string;
}

export interface FileVersion {
	size: number;
	modified: string;
	generation: string | null;
}
/** What an upload link is for. A copy takes its bytes from its source, never from the caller. */
type Purpose = 'put' | 'multipart' | 'copy';

export type ObjectStore = Pick<
	StorageClient,
	| 'list'
	| 'putNew'
	| 'createUpload'
	| 'uploadPart'
	| 'completeUpload'
	| 'abortUpload'
	| 'deleteVersions'
>;

export function partCount(size: number): number {
	return Math.max(1, Math.ceil(size / PART_SIZE));
}

export function partLength(size: number, n: number): number {
	return n < partCount(size) ? PART_SIZE : size - PART_SIZE * (partCount(size) - 1);
}

export function storageFailure(err: unknown): never {
	if (err instanceof FileError) throw err;
	if (err instanceof StorageError) {
		if (err.status === 412 || err.code === 'PreconditionFailed')
			throw new FileError(
				409,
				'A file with this name already exists.',
				'Choose another name. The stored file may be the only copy.',
				'taken'
			);
		if (err.code === 'NoSuchBucket') throw new FileError(404, 'There is no such bucket.');
		if (err.code === 'NoSuchUpload')
			throw new FileError(409, 'This upload has ended. Start it again.');
		if (err.code === 'AccessDenied')
			throw new FileError(403, 'The console is not allowed to do that in this bucket.');
		if (err.status === 503 || err.status === 429)
			throw new FileError(503, 'Storage is busy. Try again in a minute.');
		if (err.status === 400) throw new FileError(400, 'Storage refused the request.');
	}
	if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError'))
		throw new FileError(503, 'Storage did not answer in time. Try again in a minute.');
	throw new FileError(502, 'Something went wrong.');
}

export abstract class StoredFiles implements FileStore {
	constructor(
		protected readonly store: ObjectStore,
		protected readonly key: Promise<TokenKey>,
		protected readonly now: () => number = Date.now
	) {}

	abstract access(bucket: string): Promise<ConsoleAccess | null>;
	/** The files named, null for one that is gone, in the order of `keys`. */
	protected abstract versions(
		bucket: string,
		keys: string[],
		at?: ListPage
	): Promise<(FileVersion | null)[]>;

	readonly maxDelete: number = MAX_DELETE;

	protected async exists(bucket: string, key: string): Promise<boolean> {
		return (await this.versions(bucket, [key]))[0] !== null;
	}

	protected nowS() {
		return Math.floor(this.now() / 1000);
	}

	protected async need(bucket: string, write: boolean) {
		const a = await this.access(bucket);
		if (!a) throw new FileError(404, `There is no bucket "${bucket}" the console can open.`);
		if (write && a !== 'read_write')
			throw new FileError(
				403,
				'The console has read-only access to this bucket.',
				'Allow uploads and deletes on the bucket list.'
			);
	}

	async list(bucket: string, prefix: string, cursor?: string): Promise<FileListing> {
		if (!validPrefix(prefix)) throw new FileError(400, 'That folder path is not valid.');
		if (
			cursor !== undefined &&
			(cursor.length > 1024 ||
				[...cursor].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f))
		)
			throw new FileError(400, 'That page link is not valid.');
		await this.need(bucket, false);
		let page;
		try {
			page = await this.store.list(bucket, {
				prefix,
				delimiter: '/',
				token: cursor,
				maxKeys: PAGE
			});
		} catch (err) {
			storageFailure(err);
		}
		return {
			folders: page.folders
				.filter((p) => p.startsWith(prefix) && p.length > prefix.length && validPrefix(p))
				.map((p) => ({ prefix: p, name: p.slice(prefix.length, -1) })),
			files: page.files
				.filter((f) => f.key.startsWith(prefix) && f.key !== prefix)
				.map((f) => ({
					key: f.key,
					name: lastSegment(f.key),
					size: f.size,
					type: '',
					modified: isoOrEmpty(f.modified),
					etag: f.etag
				})),
			next: page.next
		};
	}

	async startUpload(
		bucket: string,
		key: string,
		size: number,
		type: string,
		origin: string,
		from?: CopySource
	): Promise<PutTarget | MultipartTarget> {
		if (!validKey(key)) throw new FileError(400, 'That file name or path is not allowed.');
		if (!Number.isSafeInteger(size) || size < 0) throw new FileError(400, 'The size is missing.');
		if (size > MAX_UPLOAD)
			throw new FileError(
				413,
				`The console uploads files up to ${MAX_UPLOAD / GiB} GiB using ${PART_SIZE / MiB} MiB parts.`,
				'Split larger files and upload the pieces separately.'
			);
		if (!CONTENT_TYPE.test(type))
			throw new FileError(400, 'The console cannot store the content type of this file.');
		// The copy of a file without a type has none either.
		const contentType = type || (from ? '' : 'application/octet-stream');
		await this.need(bucket, true);
		if (await this.exists(bucket, key))
			throw new FileError(
				409,
				`"${key}" already exists.`,
				'Choose another name. The stored file may be the only copy.',
				'taken'
			);
		const key_ = await this.key;
		const base = `${origin}/buckets/${bucket}/upload`;
		// A move always has an upload id: storage deletes the source only while the file that very
		// upload stored is in place.
		if (size < PART_SIZE && !from?.erase) {
			const exp = this.nowS() + PUT_TTL_S;
			const token = await seal(key_, from ? 'copy' : 'put', exp, {
				b: bucket,
				k: key,
				s: size,
				t: contentType,
				from
			} satisfies UploadGrant);
			return {
				method: 'PUT',
				url: `${base}/object?t=${encodeURIComponent(token)}`,
				expires_at: isoSeconds(exp)
			};
		}
		let uploadId: string;
		try {
			uploadId = await this.store.createUpload(bucket, key, contentType);
		} catch (err) {
			storageFailure(err);
		}
		const exp = this.nowS() + MULTIPART_TTL_S;
		const token = await seal(key_, from ? 'copy' : 'multipart', exp, {
			b: bucket,
			k: key,
			s: size,
			t: contentType,
			u: uploadId,
			from
		} satisfies UploadGrant);
		const t = encodeURIComponent(token);
		return {
			method: 'MULTIPART',
			part_url: `${base}/part?t=${t}`,
			complete_url: `${base}/complete`,
			abort_url: `${base}/abort`,
			token,
			part_size: PART_SIZE,
			part_count: partCount(size),
			expires_at: isoSeconds(exp)
		};
	}

	async uploadGrant(
		bucket: string,
		token: string | null,
		purpose: Purpose | Purpose[],
		{ expired = false }: { expired?: boolean } = {}
	): Promise<UploadGrant> {
		let g: UploadGrant | null = null;
		for (const p of [purpose].flat())
			g ??= await open<UploadGrant>(await this.key, p, token, expired ? 0 : this.nowS());
		if (
			!g ||
			g.b !== bucket ||
			typeof g.k !== 'string' ||
			typeof g.s !== 'number' ||
			typeof g.t !== 'string'
		)
			throw new FileError(
				403,
				'This upload link is not valid or has expired.',
				'Start the upload again.'
			);
		return g;
	}

	async putObject(g: UploadGrant, body: ReadableStream<Uint8Array> | null, length: number) {
		if (!body || length !== g.s)
			throw new FileError(400, 'The file size does not match the upload.');
		await this.need(g.b, true);
		try {
			return await this.store.putNew(g.b, g.k, body, length, g.t);
		} catch (err) {
			storageFailure(err);
		}
	}

	async putPart(
		g: UploadGrant,
		part: number,
		body: ReadableStream<Uint8Array> | null,
		length: number
	) {
		if (!g.u || !Number.isInteger(part) || part < 1 || part > partCount(g.s))
			throw new FileError(400, 'There is no such part.');
		if (!body || length !== partLength(g.s, part))
			throw new FileError(400, 'The part size does not match the upload.');
		try {
			return await this.store.uploadPart(g.b, g.k, g.u, part, body, length);
		} catch (err) {
			storageFailure(err);
		}
	}

	async complete(g: UploadGrant, parts: { part: number; etag: string }[]) {
		const n = partCount(g.s);
		if (
			!g.u ||
			parts.length !== n ||
			parts.some((p, i) => p.part !== i + 1 || typeof p.etag !== 'string' || p.etag.length > 200)
		)
			throw new FileError(400, 'The list of parts is not complete.');
		try {
			return await this.store.completeUpload(g.b, g.k, g.u, parts);
		} catch (err) {
			storageFailure(err);
		}
	}

	/**
	 * Storage answers a completion sent again from its first result, whatever the name holds by then.
	 * This asks for proof: storage first looks whether this upload's file is in its place. It would
	 * then delete only a file with both the new random key and the zero version.
	 */
	async confirmStored(g: UploadGrant) {
		const key = `upload-check-${crypto.randomUUID()}`;
		const whileCopied = { bucket: g.b, key: g.k, uploadId: g.u! };
		const found = await this.store
			.deleteVersions(g.b, [{ key, generation: NO_VERSION, whileCopied }])
			.then((result) => result.get(key))
			.catch(() => 'unknown');
		if (found === 'gone' || found === 'changed') return;
		// Also the answer once storage was rebuilt and forgot the upload, with the file still there.
		if (found === 'copy-gone')
			throw new FileError(
				409,
				"Storage cannot confirm that this upload's file is at this name now. It may be there, or it may have been replaced or deleted.",
				undefined,
				'replaced'
			);
		throw new FileError(503, 'Storage did not confirm that the file is stored.');
	}

	async abort(g: UploadGrant) {
		if (!g.u) throw new FileError(400, 'This upload has no parts.');
		try {
			await this.store.abortUpload(g.b, g.k, g.u);
		} catch (err) {
			if (err instanceof StorageError && err.code === 'NoSuchUpload') return;
			storageFailure(err);
		}
	}

	#checkKeys(keys: string[]) {
		if (keys.length === 0) throw new FileError(400, 'Choose at least one file.');
		if (keys.length > this.maxDelete)
			throw new FileError(400, `Choose at most ${this.maxDelete} files at a time.`);
		if (new Set(keys).size !== keys.length) throw new FileError(400, 'A file is listed twice.');
		if (keys.some((k) => !validKey(k))) throw new FileError(400, 'That file name is not valid.');
	}

	static async #digest(bucket: string, items: DeleteItem[]): Promise<string> {
		const canonical = JSON.stringify([bucket, items.map((x) => [x.key, x.generation])]);
		const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
		return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
	}

	async confirmDelete(bucket: string, keys: string[], at?: ListPage): Promise<DeleteConfirmation> {
		this.#checkKeys(keys);
		await this.need(bucket, true);
		const versions = await this.versions(bucket, keys, at);
		const items: DeleteItem[] = [];
		const missing: string[] = [];
		keys.forEach((key, i) => {
			const version = versions[i];
			if (!version) return void missing.push(key);
			const { size, modified, generation } = version;
			if (generation === null) throw noVersions();
			items.push({ key, size, modified, generation });
		});
		const token = await seal(await this.key, DELETE, this.nowS() + CONFIRM_TTL_S, {
			h: await StoredFiles.#digest(bucket, items)
		});
		return { items, missing, token };
	}

	async deleteFiles(bucket: string, items: DeleteItem[], token: string): Promise<DeleteResult> {
		this.#checkKeys(items.map((i) => i.key));
		const signed = await open<{ h: string }>(await this.key, DELETE, token, this.nowS());
		const expected = await StoredFiles.#digest(bucket, items);
		if (!signed || signed.h !== expected)
			throw new FileError(
				403,
				'This confirmation is not valid or has expired.',
				'Go back to the bucket and choose the files again.'
			);
		await this.need(bucket, true);
		let result: Map<string, Deletion>;
		try {
			result = await this.store.deleteVersions(bucket, items);
		} catch (err) {
			storageFailure(err);
		}
		const those = (...which: Deletion[]) =>
			items.map((i) => i.key).filter((k) => which.includes(result.get(k)!));
		return {
			deleted: those('deleted'),
			skipped: those('changed', 'gone'),
			unconfirmed: those('copy-gone', 'unknown')
		};
	}
}
