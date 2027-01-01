/** What the server answers when an upload or a copy starts. */
export type Target =
	| { method: 'PUT'; url: string }
	| {
			method: 'MULTIPART';
			part_url: string;
			complete_url: string;
			abort_url: string;
			token: string;
			part_size: number;
			part_count: number;
	  };
type Multipart = Extract<Target, { method: 'MULTIPART' }>;
type Answer = Record<string, unknown>;

/** `status` 0: no answer arrived. */
export class TransferError extends Error {
	constructor(
		message: string,
		readonly status = 0,
		/** `taken`: the name has a file. `replaced`: see `confirmStored`. */
		readonly code?: unknown
	) {
		super(message);
		this.name = 'TransferError';
	}
	/** The same request can work a moment later. */
	get passing(): boolean {
		return this.status === 0 || this.status === 429 || this.status >= 500;
	}
}

const RETRY_WAITS_MS = [1000, 3000, 8000];
const stopped = () => new Error('The transfer was stopped.');

/** Adds the form token of the signed-in session, for the console's own address only. */
function headers(url: string, csrf: string | undefined): Record<string, string> {
	return csrf && new URL(url, location.origin).origin === location.origin
		? { 'x-kofra-csrf': csrf }
		: {};
}

function checked(status: number, body: Answer, fallback: string): Answer {
	if (status >= 200 && status < 300) return body;
	const message = typeof body.message === 'string' ? body.message : fallback;
	throw new TransferError(message, status, body.code);
}

export async function post(
	url: string,
	csrf: string | undefined,
	body?: unknown,
	keepalive = false
): Promise<Answer> {
	// Not cancelled when the page navigates: an upload the server has just started must reach the
	// page, so it can still be stopped.
	const res = await fetch(url, {
		method: 'POST',
		headers: {
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
			accept: 'application/json',
			...headers(url, csrf)
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		keepalive
	}).catch(() => {
		throw new TransferError('The connection dropped.');
	});
	const answer = (await res.json().catch(() => {
		// The server did its work, but what it did is not known.
		if (res.ok) throw new TransferError('The connection dropped.');
		return {};
	})) as Answer;
	return checked(res.status, answer, `The request failed (${res.status}).`);
}

function put(
	url: string,
	csrf: string | undefined,
	body: Blob,
	type: string,
	progress: (loaded: number) => void,
	signal: AbortSignal
) {
	return new Promise<Answer>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		const abort = () => xhr.abort();
		signal.addEventListener('abort', abort, { once: true });
		xhr.open('PUT', url);
		if (type) xhr.setRequestHeader('content-type', type);
		for (const [name, value] of Object.entries(headers(url, csrf)))
			xhr.setRequestHeader(name, value);
		xhr.upload.onprogress = (e) => progress(e.loaded);
		xhr.onload = () => {
			let parsed: Answer = {};
			try {
				parsed = JSON.parse(xhr.responseText) as Answer;
			} catch {
				// Not the console's answer, such as a page it redirected to: nothing says what happened.
				if (xhr.status < 300) return reject(new TransferError('The connection dropped.'));
			}
			try {
				resolve(checked(xhr.status, parsed, `The upload failed (${xhr.status}).`));
			} catch (err) {
				reject(err);
			}
		};
		xhr.onerror = () => reject(new TransferError('The connection dropped.'));
		xhr.onabort = () => reject(stopped());
		xhr.onloadend = () => signal.removeEventListener('abort', abort);
		xhr.send(body);
	});
}

interface Steps {
	start(): Promise<Answer>;
	/** Sends part `n`, or everything when the target has no parts (`n` null). */
	send(
		target: Target,
		n: number | null,
		progress: (sent: number) => void,
		signal: AbortSignal
	): Promise<Answer>;
}

/**
 * One file on its way into a bucket. `run` tries each request again when the connection or the
 * service fails for a moment. After it gives up, the parts already stored are kept, so another
 * `run` goes on from there; `discard` drops them.
 */
export class Transfer {
	#target: Target | null = null;
	#parts: { part: number; etag: string }[] = [];
	/** A request that may have stored the file got no answer. */
	#lost = false;
	/** The last run failed, and nobody can say whether the file is stored. */
	unsure = false;
	readonly #stop = new AbortController();
	readonly #steps: Steps;
	readonly #csrf: string | undefined;
	readonly #waits: number[];

	constructor(steps: Steps, csrf: string | undefined, waits = RETRY_WAITS_MS) {
		this.#steps = steps;
		this.#csrf = csrf;
		this.#waits = waits;
	}

	/** `cleanup`: also goes on after the transfer was stopped. */
	async #again<T>(step: () => Promise<T>, cleanup = false): Promise<T> {
		for (let i = 0; ; i++) {
			try {
				return await step();
			} catch (err) {
				const wait = this.#waits[i];
				if (!(err instanceof TransferError && err.passing) || wait === undefined) throw err;
				await new Promise((done) => setTimeout(done, wait));
				if (!cleanup && this.#stop.signal.aborted) throw stopped();
			}
		}
	}

	async run(progress: (sent: number) => void): Promise<Answer> {
		try {
			if (!this.#target) {
				const target = await this.#again(() => this.#steps.start());
				if (target.method !== 'PUT' && target.method !== 'MULTIPART')
					throw new Error('The transfer could not start.');
				this.#target = target as unknown as Target;
				this.#parts = [];
			}
			const target = this.#target;
			if (this.#stop.signal.aborted) throw stopped();
			const answer =
				target.method === 'PUT'
					? await this.#store(() => this.#steps.send(target, null, progress, this.#stop.signal))
					: await this.#inParts(target, progress);
			this.#target = null;
			this.#lost = this.unsure = false;
			return answer;
		} catch (err) {
			const replaced = err instanceof TransferError && err.code === 'replaced';
			this.unsure = this.#lost || replaced;
			// That upload is over. Another run starts a new one.
			if (replaced) this.#lost = false;
			if (!(err instanceof TransferError && err.passing) || this.#target?.method === 'PUT')
				this.#drop();
			if (this.#lost && err instanceof TransferError && [404, 409].includes(err.status))
				throw new TransferError(
					`${err.message} The first try may have finished.`,
					err.status,
					err.code
				);
			throw err;
		}
	}

	/** The request that puts the file in the bucket. */
	#store(step: () => Promise<Answer>) {
		return this.#again(async () => {
			try {
				return await step();
			} catch (err) {
				if (err instanceof TransferError && err.passing) this.#lost = true;
				throw err;
			}
		});
	}

	async #inParts(target: Multipart, progress: (sent: number) => void) {
		for (let n = this.#parts.length + 1; n <= target.part_count; n++) {
			const before = (n - 1) * target.part_size;
			progress(before);
			const r = await this.#again(() =>
				this.#steps.send(target, n, (sent) => progress(before + sent), this.#stop.signal)
			);
			if (this.#stop.signal.aborted) throw stopped();
			this.#parts.push({ part: n, etag: String(r.etag ?? '') });
		}
		return this.#store(() =>
			post(target.complete_url, this.#csrf, {
				token: target.token,
				parts: this.#parts,
				// Then the server has storage prove that the file is there: see `confirmStored`.
				...(this.#lost && { again: true })
			})
		);
	}

	/** Storage never clears an unfinished upload on its own: this drops its stored parts. */
	#drop() {
		const target = this.#target;
		this.#target = null;
		if (target?.method !== 'MULTIPART') return;
		// keepalive lets the first try finish while the page goes away. More tries need the page: the
		// token opens the upload, so it is never stored in the browser.
		const { abort_url, token } = target;
		this.#again(() => post(abort_url, this.#csrf, { token }, true), true).catch(() => {});
	}

	discard() {
		this.#stop.abort();
		this.#drop();
	}
}

export function upload(bucket: string, key: string, file: File, csrf: string | undefined) {
	return new Transfer(
		{
			start: () =>
				post(`/buckets/${encodeURIComponent(bucket)}/upload`, csrf, {
					key,
					size: file.size,
					type: file.type
				}),
			send(target, n, progress, signal) {
				if (target.method === 'PUT' || n === null)
					return put((target as { url: string }).url, csrf, file, file.type, progress, signal);
				const start = (n - 1) * target.part_size;
				const blob = file.slice(start, Math.min(start + target.part_size, file.size));
				const url = `${target.part_url}&n=${n}`;
				return put(url, csrf, blob, 'application/octet-stream', progress, signal);
			}
		},
		csrf
	);
}

export interface Copy {
	bucket: string;
	key: string;
	etag: string;
	toBucket: string;
	toKey: string;
	/** What the confirmation page of a move gave, and whether its box is ticked; null for a copy. */
	move: { token: string; confirm: boolean } | null;
}

/** The server moves the bytes, so progress goes up a part at a time. */
export function copy(c: Copy, csrf: string | undefined) {
	return new Transfer(
		{
			start: () =>
				post(`/buckets/${encodeURIComponent(c.bucket)}/copy`, csrf, {
					key: c.key,
					etag: c.etag,
					to_bucket: c.toBucket,
					to_key: c.toKey,
					...(c.move && { move: true, token: c.move.token, confirm: c.move.confirm ? 'yes' : '' })
				}),
			send: (target, n) => post(copyUrl(target, n), csrf)
		},
		csrf
	);
}

function copyUrl(target: Target, n: number | null) {
	const url = new URL(target.method === 'PUT' ? target.url : target.part_url, location.origin);
	url.pathname = url.pathname.replace(/\/(object|part)$/, '/copy');
	if (n !== null) url.searchParams.set('n', String(n));
	return url.href;
}
