import type { DemoApi } from '@kofra/api/demo';
import { DEMO_MAX_UPLOAD, demoFilePath } from './demo.js';

export type ConsoleAccess = 'read' | 'read_write';

export interface FileEntry {
	key: string;
	name: string;
	size: number;
	type: string;
	modified: string;
	etag: string;
}

export interface FileListing {
	folders: { prefix: string; name: string }[];
	files: FileEntry[];
	next: string | null;
}

export interface PutTarget {
	method: 'PUT';
	url: string;
	expires_at: string;
}

export interface MultipartTarget {
	method: 'MULTIPART';
	part_url: string;
	complete_url: string;
	abort_url: string;
	token: string;
	part_size: number;
	part_count: number;
	expires_at: string;
}

export interface OtherBucket {
	name: string;
	stored_bytes: number;
	object_count: number;
}

export interface DeleteItem {
	key: string;
	size: number;
	modified: string;
	/** The version id storage gave this one stored file; a file stored again has another. */
	generation: string;
}

export interface DeleteConfirmation {
	items: DeleteItem[];
	missing: string[];
	token: string;
}

export interface DeleteResult {
	deleted: string[];
	/** Kept because it changed, or already gone. */
	skipped: string[];
	/** Storage did not say whether it deleted these. */
	unconfirmed: string[];
}

export class FileError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly hint?: string,
		/** For the page that uploads: `taken`, the name has a file; `replaced`, see `confirmStored`. */
		readonly code?: 'taken' | 'replaced'
	) {
		super(message);
		this.name = 'FileError';
	}
}

/** The page of a listing the person was on, so its files can be looked up together. */
export interface ListPage {
	prefix: string;
	cursor?: string;
}

export interface FileDetails {
	key: string;
	size: number;
	type: string;
	modified: string;
	etag: string;
	/** See `DeleteItem`; null where storage names no versions. */
	generation: string | null;
	/** Stored headers that a copy made here would not carry. */
	unkept: string[];
	/** Stored compressed (Content-Encoding): a copy made here would not say so. */
	encoded: boolean;
}

export interface CopyRequest {
	key: string;
	etag: string;
	toBucket: string;
	toKey: string;
	/** A move carries the token of its confirmation page; null for a copy. */
	moveToken: string | null;
}

export interface MoveConfirmation {
	file: FileDetails;
	token: string;
}

/**
 * How a move ended. `kept`: another file is at the old name now. `copy-gone`: storage
 * does not know the file at the new place as this copy, so this step deleted nothing. That says
 * nothing about either file: an earlier try may have deleted the original.
 */
export type MoveResult = 'moved' | 'kept' | 'copy-gone' | 'unconfirmed';

export interface FileStore {
	/** The most files one delete takes. */
	readonly maxDelete: number;
	access(bucket: string): Promise<ConsoleAccess | null>;
	list(bucket: string, prefix: string, cursor?: string): Promise<FileListing>;
	startUpload(
		bucket: string,
		key: string,
		size: number,
		type: string,
		origin: string
	): Promise<PutTarget | MultipartTarget>;
	confirmDelete?(bucket: string, keys: string[], at?: ListPage): Promise<DeleteConfirmation>;
	deleteFiles?(bucket: string, items: DeleteItem[], token: string): Promise<DeleteResult>;
	details?(bucket: string, key: string): Promise<FileDetails>;
	/** The file itself, as a response to pass on. */
	download?(bucket: string, key: string, asked: Headers): Promise<Response>;
	/** Starts a copy, in the same steps as an upload; the console moves the bytes. */
	startCopy?(
		bucket: string,
		copy: CopyRequest,
		origin: string
	): Promise<PutTarget | MultipartTarget>;
	/** What a move would do, and the token `startCopy` asks for before it starts one. */
	confirmMove?(
		bucket: string,
		move: Pick<CopyRequest, 'key' | 'toBucket' | 'toKey'>
	): Promise<MoveConfirmation>;
	/** Unfinished multipart uploads (they keep a bucket from being deleted), and stopping them. */
	openUploads?(bucket: string): Promise<OpenUploads>;
	stopOpenUploads?(
		bucket: string,
		token: string
	): Promise<{ stopped: number; failed: number; unreachable: number; left: number }>;
	otherBuckets?(): Promise<OtherBucket[]>;
	connect?(bucket: string, access: ConsoleAccess): Promise<void>;
}

export interface OpenUploads {
	stale: number;
	unreachable: number;
	recent: number;
	/** The bucket has more unfinished uploads than were read and counted. */
	capped: boolean;
	empty: boolean;
	token: string;
}

// One storage call per file (HEAD on the confirmation, DELETE in the action), plus a few for
// access: kept well inside the platform's limit of 32 calls to another Worker per request.
export const MAX_DELETE = 25;

const TTL_SECONDS = 900;
const isoSeconds = (s: number) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');

export function demoFiles(demo: DemoApi): FileStore {
	return {
		maxDelete: MAX_DELETE,
		async access(bucket) {
			return demo.listFiles(bucket, '') ? 'read_write' : null;
		},
		async list(bucket, prefix) {
			const l = demo.listFiles(bucket, prefix);
			if (!l) throw new FileError(404, `There is no bucket "${bucket}".`);
			return {
				folders: l.folders,
				files: l.files.map((f) => ({ ...f, etag: '' })),
				next: null
			};
		},
		async startUpload(bucket, key, size, _type, origin) {
			if (size > DEMO_MAX_UPLOAD)
				throw new FileError(
					413,
					'The demo accepts files up to 25 MB.',
					'A real workspace has no per-file limit here.'
				);
			if (!demo.listFiles(bucket, '')) throw new FileError(404, `There is no bucket "${bucket}".`);
			const expires = Math.floor(Date.now() / 1000) + TTL_SECONDS;
			return {
				method: 'PUT',
				url: `${origin}${demoFilePath(bucket, key)}?expires=${expires}`,
				expires_at: isoSeconds(expires)
			};
		}
	};
}
