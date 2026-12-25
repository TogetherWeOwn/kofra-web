import { error } from '@sveltejs/kit';
import type { DemoApi } from '@kofra/api/demo';
import { validPrefix } from '#lib/paths.js';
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
	etag: string;
}

export interface DeleteConfirmation {
	items: DeleteItem[];
	missing: string[];
	token: string;
}

export interface DeleteResult {
	deleted: string[];
	skipped: string[];
	failed: string[];
}

export class FileError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly hint?: string
	) {
		super(message);
		this.name = 'FileError';
	}
}

export interface FileStore {
	access(bucket: string): Promise<ConsoleAccess | null>;
	list(bucket: string, prefix: string, cursor?: string): Promise<FileListing>;
	startUpload(
		bucket: string,
		key: string,
		size: number,
		type: string,
		origin: string
	): Promise<PutTarget | MultipartTarget>;
	confirmDelete?(bucket: string, keys: string[]): Promise<DeleteConfirmation>;
	deleteFiles?(bucket: string, items: DeleteItem[], token: string): Promise<DeleteResult>;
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

export function unavailableFiles(): FileStore {
	const no = () => error(503, { message: 'Files are not available in this workspace yet.' });
	return {
		access: async () => no(),
		list: async () => no(),
		startUpload: async () => no()
	};
}

interface LiveObjectPage {
	data: { key: string; size_bytes: number; last_modified_at: string }[];
	prefixes: string[];
	next_cursor: string | null;
}

export function liveFiles(fetch: NonNullable<App.Locals['apiFetch']>): FileStore {
	return {
		...unavailableFiles(),
		async access() {
			return 'read';
		},
		async list(bucket, prefix, cursor) {
			const query = new URLSearchParams({ delimiter: '/', limit: '200' });
			if (prefix) query.set('prefix', prefix);
			if (cursor !== undefined) query.set('cursor', cursor);
			const response = await fetch(`/v1/buckets/${encodeURIComponent(bucket)}/objects?${query}`, {
				redirect: 'manual'
			});
			if (!response.ok) {
				if (response.status === 400)
					throw new FileError(400, 'That folder or page link is not valid.');
				if (response.status === 403 || response.status === 404)
					throw new FileError(response.status, 'The console cannot open this bucket.');
				throw new FileError(503, 'Files are temporarily unavailable. Try again in a minute.');
			}
			const page: LiveObjectPage = await response.json();
			return {
				folders: page.prefixes
					.filter((folder) => folder.startsWith(prefix) && folder !== prefix && validPrefix(folder))
					.map((folder) => ({ prefix: folder, name: folder.slice(prefix.length, -1) })),
				files: page.data
					.filter((file) => file.key.startsWith(prefix) && file.key !== prefix)
					.map((file) => ({
						key: file.key,
						name: file.key.slice(prefix.length),
						size: file.size_bytes,
						type: '',
						modified: file.last_modified_at,
						etag: ''
					})),
				next: page.next_cursor
			};
		}
	};
}
