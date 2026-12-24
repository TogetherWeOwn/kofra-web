import {
	FileError,
	type ConsoleAccess,
	type DeleteItem,
	type DeleteResult,
	type OpenUploads,
	type OtherBucket
} from '../files.js';
import {
	BUCKET_NAME,
	CONFIRM_TTL_S,
	isoOrEmpty,
	MULTIPART_TTL_S,
	storageFailure,
	StoredFiles,
	type FileVersion
} from '../stored-files.js';
import { StorageError, type StorageClient } from '../storage/client.js';
import { open, seal, type TokenKey } from '../tokens.js';
import type { Tenant0Api } from './api.js';

/** Uploads stopped per request: inside the platform's limit of 32 calls to another Worker. */
const STOP_BATCH = 20;

export class Tenant0Files extends StoredFiles {
	readonly #api: Tenant0Api;
	readonly #storage: StorageClient;

	constructor(api: Tenant0Api, storage: StorageClient, key: Promise<TokenKey>, now?: () => number) {
		super(storage, key, now);
		this.#api = api;
		this.#storage = storage;
	}

	async access(bucket: string): Promise<ConsoleAccess | null> {
		if (!BUCKET_NAME.test(bucket)) return null;
		let perms;
		try {
			perms = await this.#api.consoleAccess();
		} catch (err) {
			storageFailure(err);
		}
		const perm = perms.get(bucket);
		return perm === 'rw' ? 'read_write' : perm === 'ro' ? 'read' : null;
	}

	protected async versions(bucket: string, keys: string[]): Promise<(FileVersion | null)[]> {
		const out: (FileVersion | null)[] = [];
		try {
			for (let i = 0; i < keys.length; i += 8) {
				const batch = keys.slice(i, i + 8);
				const heads = await Promise.all(batch.map((k) => this.#storage.head(bucket, k)));
				for (const h of heads)
					out.push(h && { size: h.size, modified: isoOrEmpty(h.modified), etag: h.etag });
			}
		} catch (err) {
			storageFailure(err);
		}
		return out;
	}

	protected async remove(bucket: string, items: DeleteItem[]): Promise<DeleteResult> {
		const result: DeleteResult = { deleted: [], skipped: [], unconfirmed: [] };
		for (const item of items) {
			try {
				await this.#storage.deleteObject(bucket, item.key, item.etag);
				result.deleted.push(item.key);
			} catch (err) {
				// If-Match answers 412 for a file changed since the page was shown, 404 for one gone.
				if (err instanceof StorageError && (err.status === 412 || err.status === 404))
					result.skipped.push(item.key);
				else result.unconfirmed.push(item.key);
			}
		}
		this.#api.forget();
		return result;
	}

	static async #uploadsDigest(bucket: string, uploads: { key: string; uploadId: string }[]) {
		const ids = uploads
			.map((u) => [u.key, u.uploadId])
			.sort((a, b) => (a.join('\n') < b.join('\n') ? -1 : 1));
		const d = await crypto.subtle.digest(
			'SHA-256',
			new TextEncoder().encode(JSON.stringify([bucket, ids]))
		);
		return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
	}

	async #open(bucket: string) {
		try {
			// Five pages at most, so a stop stays inside the 32-call limit (1 + 5 + STOP_BATCH).
			return await this.#storage.openUploads(bucket, 5);
		} catch (err) {
			storageFailure(err);
		}
	}

	static #addressable(key: string): boolean {
		return !key.split('/').some((s) => s === '.' || s === '..');
	}

	#stale<T extends { initiated: number }>(uploads: T[]): T[] {
		const cutoff = this.now() - (MULTIPART_TTL_S + 3600) * 1000;
		return uploads.filter((u) => u.initiated < cutoff);
	}

	async openUploads(bucket: string): Promise<OpenUploads> {
		await this.need(bucket, false);
		let first;
		try {
			first = await this.#storage.list(bucket, { delimiter: '', maxKeys: 1 });
		} catch (err) {
			storageFailure(err);
		}
		const { uploads, capped } = await this.#open(bucket);
		const old = this.#stale(uploads);
		const stale = old.filter((u) => Tenant0Files.#addressable(u.key));
		const token = await seal(await this.key, 'stop-uploads', this.nowS() + CONFIRM_TTL_S, {
			h: await Tenant0Files.#uploadsDigest(bucket, stale)
		});
		return {
			stale: stale.length,
			unreachable: old.length - stale.length,
			recent: uploads.length - old.length,
			capped,
			empty: first.files.length === 0 && first.folders.length === 0,
			token
		};
	}

	async stopOpenUploads(
		bucket: string,
		token: string
	): Promise<{ stopped: number; failed: number; unreachable: number; left: number }> {
		await this.need(bucket, true);
		const signed = await open<{ h: string }>(await this.key, 'stop-uploads', token, this.nowS());
		const stale = this.#stale((await this.#open(bucket)).uploads).filter((u) =>
			Tenant0Files.#addressable(u.key)
		);
		if (!signed || signed.h !== (await Tenant0Files.#uploadsDigest(bucket, stale)))
			throw new FileError(
				409,
				'The unfinished uploads changed since the page was shown.',
				'Open the delete page again.'
			);
		let stopped = 0;
		let failed = 0;
		let unreachable = 0;
		try {
			for (const u of stale.slice(0, STOP_BATCH)) {
				try {
					await this.#storage.abortUpload(bucket, u.key, u.uploadId);
					stopped++;
				} catch (err) {
					if (err instanceof StorageError && err.code === 'NoSuchUpload') stopped++;
					else if (err instanceof StorageError && err.code === 'InvalidKey') unreachable++;
					else failed++;
				}
			}
		} finally {
			this.#api.forget();
		}
		return { stopped, failed, unreachable, left: Math.max(0, stale.length - STOP_BATCH) };
	}

	async otherBuckets(): Promise<OtherBucket[]> {
		let buckets, access;
		try {
			[{ buckets }, access] = await Promise.all([this.#api.usage(), this.#api.consoleAccess()]);
		} catch (err) {
			storageFailure(err);
		}
		return buckets
			.filter((b) => BUCKET_NAME.test(b.name) && !access.has(b.name))
			.map((b) => ({
				name: b.name,
				stored_bytes: Math.max(0, b.live_bytes),
				object_count: Math.max(0, b.live_objects)
			}))
			.sort((a, b) => a.name.localeCompare(b.name));
	}

	async connect(bucket: string, access: ConsoleAccess): Promise<void> {
		if (!BUCKET_NAME.test(bucket)) throw new FileError(404, 'There is no such bucket.');
		const current = await this.access(bucket);
		if (current === 'read_write' || current === access) return;
		// The admin API has no list of all buckets: a bucket the counters do not show yet (an
		// empty one) is still opened, and the grant itself answers 404 for one that does not exist.
		try {
			await this.#storage.grant(
				this.#api.consoleKeyId,
				bucket,
				access === 'read_write' ? 'rw' : 'ro'
			);
		} catch (err) {
			if (err instanceof StorageError && err.code === 'GrantNarrowingRefused') return;
			storageFailure(err);
		}
		this.#api.forget();
	}
}
