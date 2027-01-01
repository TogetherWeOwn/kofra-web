import { expect, it, vi } from 'vitest';
import { readJson } from './uploads.js';

function jsonRequest(chunks: Uint8Array[], cancel = vi.fn()) {
	return new Request('https://console.example/upload', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		duplex: 'half',
		body: new ReadableStream({
			pull(controller) {
				const next = chunks.shift();
				if (next) controller.enqueue(next);
				else controller.close();
			},
			cancel
		})
	} as RequestInit);
}

it('accepts a split UTF-8 character at the JSON byte limit', async () => {
	const bytes = new TextEncoder().encode('{"key":"é"}'.padEnd(999_999));
	expect(await readJson(jsonRequest([bytes.slice(0, 9), bytes.slice(9)]))).toEqual({ key: 'é' });
});

it('cancels oversized JSON before consuming the rest of the upload', async () => {
	const cancel = vi.fn();
	const chunks = [new Uint8Array(999_999), new Uint8Array(2), new Uint8Array(8), new Uint8Array(8)];
	await expect(readJson(jsonRequest(chunks, cancel))).rejects.toMatchObject({ status: 413 });
	expect(cancel).toHaveBeenCalledOnce();
});
