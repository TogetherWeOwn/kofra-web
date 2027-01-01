import type { Kofra } from '@kofra/api';
import { validKey } from '#lib/paths.js';
import type { WorkspaceSummary } from './account/types.js';
import type { Upstream } from './config.js';
import {
	FileError,
	type ConsoleAccess,
	type CopyRequest,
	type FileDetails,
	type ListPage,
	type MoveConfirmation,
	type MoveResult
} from './files.js';
import { failure, generationOf, noVersions, type Deletion } from './storage/client.js';
import { createPresignedStore, type PresignedStore } from './storage/presigned.js';
import {
	BUCKET_NAME,
	CONFIRM_TTL_S,
	isoOrEmpty,
	PART_SIZE,
	partCount,
	partLength,
	storageFailure,
	StoredFiles,
	type CopySource,
	type FileVersion,
	type UploadGrant
} from './stored-files.js';
import { open, seal, type TokenKey } from './tokens.js';
import { WRITERS } from './workspace.js';

/** Headers stored with a file that the API's upload links cannot carry over to a copy. */
const UNKEPT = /^(x-amz-meta-.+|cache-control|content-disposition|content-language|expires)$/;

const changed = () =>
	new FileError(
		409,
		'The file changed after this page was opened.',
		'Reload the page and start again.'
	);

type Destination = Pick<CopyRequest, 'key' | 'toBucket' | 'toKey'>;
/** What a confirmed move stands for: a file at one version, headers included, and where it goes. */
const moveSummary = (bucket: string, { toBucket, toKey }: Destination, file: FileDetails) =>
	JSON.stringify([bucket, file.key, file.generation, toBucket, toKey]);

const AFTER_MOVE: Record<Deletion, MoveResult> = {
	deleted: 'moved',
	// Storage checks the copy first, so it is there: an earlier try of this step was not answered.
	gone: 'moved',
	changed: 'kept',
	'copy-gone': 'copy-gone',
	unknown: 'unconfirmed'
};

/** The files of a workspace at kofra.io, read and changed through links the API signs. */
export class LiveFiles extends StoredFiles {
	readonly #store: PresignedStore;
	readonly #access: ConsoleAccess;
	/** The confirmation reads each file: two calls, one to the API and one to storage. */
	override readonly maxDelete = 10;

	constructor(
		api: Kofra,
		outbound: Upstream | null,
		role: WorkspaceSummary['role'] | undefined,
		key: Promise<TokenKey>,
		now?: () => number
	) {
		const store = createPresignedStore(api, outbound);
		super(store, key, now);
		this.#store = store;
		this.#access = role && WRITERS.includes(role) ? 'read_write' : 'read';
	}

	/** From the role alone. The API decides again, and also whether the bucket is this workspace's. */
	async access(): Promise<ConsoleAccess> {
		return this.#access;
	}

	protected override async need(_bucket: string, write: boolean) {
		if (write && this.#access !== 'read_write')
			throw new FileError(
				403,
				'Your role can open and download files, not change them.',
				'Ask an owner or admin of the workspace for the member role.'
			);
	}

	protected override async exists(bucket: string, key: string): Promise<boolean> {
		try {
			// A key is the first in order of everything that starts with it.
			const { files } = await this.#store.list(bucket, { prefix: key, maxKeys: 1 });
			return files[0]?.key === key;
		} catch (err) {
			storageFailure(err);
		}
	}

	/** Read from each file itself: a listing has no version ids. It only tells which files are empty. */
	protected async versions(
		bucket: string,
		keys: string[],
		at?: ListPage
	): Promise<(FileVersion | null)[]> {
		const empty = new Set<string>();
		if (at)
			try {
				const { prefix, cursor: token } = at;
				const page = await this.#store.list(bucket, {
					prefix,
					token,
					delimiter: '/',
					maxKeys: 200
				});
				for (const f of page.files) if (f.size === 0) empty.add(f.key);
			} catch (err) {
				// A page link that is no longer good only costs the extra calls for empty files.
				if (!(err instanceof FileError && err.status === 400)) storageFailure(err);
			}
		return Promise.all(
			keys.map((key) =>
				this.details(bucket, key, empty.has(key)).catch((err) => {
					if (err instanceof FileError && err.status === 404) return null;
					throw err;
				})
			)
		);
	}

	async #get(bucket: string, key: string, headers: Record<string, string>): Promise<Response> {
		if (!validKey(key)) throw new FileError(400, 'That file name is not valid.');
		let res: Response;
		try {
			res = await this.#store.get(bucket, key, headers);
			if (!res.ok && res.status !== 304 && res.status !== 416) {
				const err = await failure(res);
				if (err.status === 404 && err.code !== 'NoSuchBucket')
					throw new FileError(404, `There is no file "${key}" in this bucket.`);
				throw err;
			}
		} catch (err) {
			storageFailure(err);
		}
		return res;
	}

	async details(bucket: string, key: string, empty = false): Promise<FileDetails> {
		let res = await this.#get(bucket, key, empty ? {} : { range: 'bytes=0-0' });
		if (res.status === 416) {
			// An empty file has no first byte.
			await res.body?.cancel();
			res = await this.#get(bucket, key, {});
		}
		await res.body?.cancel();
		const h = res.headers;
		const total = /\/([0-9]+)$/.exec(h.get('content-range') ?? '')?.[1];
		return {
			key,
			size: Number(total ?? h.get('content-length') ?? 0),
			type: h.get('content-type') ?? '',
			modified: isoOrEmpty(h.get('last-modified') ?? ''),
			etag: h.get('etag') ?? '',
			generation: generationOf(h),
			unkept: [...h]
				// Storage answers every file with no-transform; alone it was not stored with the file.
				.filter(
					([name, value]) =>
						UNKEPT.test(name) && !(name === 'cache-control' && value === 'no-transform')
				)
				.map(([name]) => name)
				.sort(),
			encoded: !['', 'identity'].includes(h.get('content-encoding') ?? '')
		};
	}

	async download(bucket: string, key: string, asked: Headers): Promise<Response> {
		const pass: Record<string, string> = {};
		for (const name of ['range', 'if-range']) {
			const value = asked.get(name);
			if (value !== null) pass[name] = value;
		}
		return this.#get(bucket, key, pass);
	}

	/** The file a copy or move starts from, when it can go there. */
	async #source(bucket: string, { key, toBucket, toKey }: Destination): Promise<FileDetails> {
		await this.need(bucket, true);
		if (!BUCKET_NAME.test(toBucket)) throw new FileError(404, `There is no bucket "${toBucket}".`);
		if (!validKey(toKey)) throw new FileError(400, 'That file name or path is not allowed.');
		if (toBucket === bucket && toKey === key)
			throw new FileError(400, 'That is where the file already is.', 'Change its name or bucket.');
		const source = await this.details(bucket, key);
		if (source.encoded)
			throw new FileError(
				422,
				'This file is stored compressed (Content-Encoding), which a copy made here would lose.',
				'Copy it with an S3 tool.'
			);
		return source;
	}

	async confirmMove(bucket: string, move: Destination): Promise<MoveConfirmation> {
		const file = await this.#source(bucket, move);
		if (file.generation === null) throw noVersions();
		if (await this.exists(move.toBucket, move.toKey))
			throw new FileError(
				409,
				`"${move.toKey}" already exists.`,
				'Choose another name for this move. Do not delete that file to free the name: it may be the only copy of a file moved there before.'
			);
		const token = await seal(await this.key, 'move', this.nowS() + CONFIRM_TTL_S, {
			h: moveSummary(bucket, move, file)
		});
		return { file, token };
	}

	async startCopy(bucket: string, copy: CopyRequest, origin: string) {
		const source = await this.#source(bucket, copy);
		if (!source.etag || source.etag !== copy.etag) throw changed();
		const from: CopySource = { b: bucket, k: copy.key, e: source.etag };
		if (copy.moveToken !== null) {
			if (source.generation === null) throw noVersions();
			const signed = await open(await this.key, 'move', copy.moveToken, this.nowS());
			if (!signed || signed.h !== moveSummary(bucket, copy, source))
				throw new FileError(
					403,
					'This confirmation is not valid or has expired.',
					'Go back to the file and choose Move again.'
				);
			from.erase = source.generation;
		}
		return this.startUpload(copy.toBucket, copy.toKey, source.size, source.type, origin, from);
	}

	/** Stores one part of a copy, or all of a file that fits in one. */
	async copyPart(g: UploadGrant, part: number | null) {
		const { from } = g;
		if (!from) throw new FileError(400, 'This is not a copy.');
		if (
			(part === null) !== (g.u === undefined) ||
			(part !== null && (!Number.isInteger(part) || part < 1 || part > partCount(g.s)))
		)
			throw new FileError(400, 'There is no such part.');
		const start = part === null ? 0 : (part - 1) * PART_SIZE;
		const length = part === null ? g.s : partLength(g.s, part);
		const whole = length === 0;
		const res = await this.#get(
			from.b,
			from.k,
			whole ? {} : { range: `bytes=${start}-${start + length - 1}`, 'if-range': from.e }
		);
		if (
			res.headers.get('etag') !== from.e ||
			res.status !== (whole ? 200 : 206) ||
			Number(res.headers.get('content-length')) !== length
		) {
			await res.body?.cancel();
			throw changed();
		}
		if (from.erase !== undefined && generationOf(res.headers) !== from.erase) {
			await res.body?.cancel();
			throw generationOf(res.headers) === null ? noVersions() : changed();
		}
		const body = res.body ?? new Blob([]).stream();
		return part === null ? this.putObject(g, body, length) : this.putPart(g, part, body, length);
	}

	/** Copies a file that fits in one request. Safe to send again. */
	async copyWhole(g: UploadGrant): Promise<void> {
		try {
			await this.copyPart(g, null);
		} catch (err) {
			// The answer to an earlier try can be lost: then the same bytes are there already.
			if (!(err instanceof FileError && [404, 409].includes(err.status))) throw err;
			const stored = await this.details(g.b, g.k).catch(() => null);
			const same =
				stored?.etag === g.from?.e &&
				stored?.size === g.s &&
				stored.type === g.t &&
				!stored.encoded;
			if (!same) throw err;
		}
	}

	/**
	 * After the upload of a copy is complete. A move then deletes the version it copied, only while
	 * the file that upload stored is in its place; storage checks both in one step. Null for a copy.
	 * Safe to send again.
	 */
	async finishMove(g: UploadGrant): Promise<MoveResult | null> {
		const { from } = g;
		if (!from?.erase || !g.u) return null;
		const whileCopied = { bucket: g.b, key: g.k, uploadId: g.u };
		try {
			const result = await this.#store.deleteVersions(from.b, [
				{ key: from.k, generation: from.erase, whileCopied }
			]);
			return AFTER_MOVE[result.get(from.k)!];
		} catch {
			// This try deleted nothing, but an earlier one may have, and got no answer.
			return 'unconfirmed';
		}
	}
}
