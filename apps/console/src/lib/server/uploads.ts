import { error, json } from '@sveltejs/kit';
import { FileError } from './files.js';
import { LiveFiles } from './live-files.js';
import { StoredFiles } from './stored-files.js';

export function storedFiles(locals: App.Locals): StoredFiles {
	if (!(locals.files instanceof StoredFiles)) error(404, { message: 'Not found.' });
	return locals.files;
}

export function liveFiles(locals: App.Locals): LiveFiles {
	if (!(locals.files instanceof LiveFiles)) error(404, { message: 'Not found.' });
	return locals.files;
}

export function declaredLength(request: Request): number {
	const raw = request.headers.get('content-length');
	if (raw === null || !/^[0-9]{1,15}$/.test(raw))
		error(411, { message: 'The upload needs a length.' });
	return Number(raw);
}

export async function answer(step: () => Promise<unknown>) {
	try {
		return json((await step()) ?? { ok: true });
	} catch (err) {
		if (err instanceof FileError) {
			const { message, hint, code, status } = err;
			return json({ message, hint, code }, { status });
		}
		throw err;
	}
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
	if (!(request.headers.get('content-type') ?? '').startsWith('application/json'))
		error(415, { message: 'Send JSON.' });
	const reader = request.body?.getReader();
	if (!reader) error(400, { message: 'Send a JSON object.' });
	const decoder = new TextDecoder();
	let remaining = 1_000_000;
	let text = '';
	try {
		for (;;) {
			const chunk = await reader.read();
			if (chunk.done) break;
			remaining -= chunk.value.byteLength;
			if (remaining < 0) {
				void reader.cancel().catch(() => {});
				error(413, { message: 'Too large.' });
			}
			text += decoder.decode(chunk.value, { stream: true });
		}
		text += decoder.decode();
	} finally {
		reader.releaseLock();
	}
	try {
		const v: unknown = JSON.parse(text);
		if (typeof v === 'object' && v !== null && !Array.isArray(v))
			return v as Record<string, unknown>;
	} catch {}
	error(400, { message: 'Send a JSON object.' });
}
