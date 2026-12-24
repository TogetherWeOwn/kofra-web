import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { LiveFiles } from '#lib/server/live-files.js';
import { POST } from '../copy/+server.js';
import type { PageProps } from './$types';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/state', () => ({ page: { data: {} } }));
const run = vi.hoisted(() => ({ done: null as object | null }));
vi.mock('#lib/copy-run.svelte.js', () => ({
	CopyRun: class {
		done = run.done;
		leave() {}
	}
}));

function post(body: object) {
	const files = Object.create(LiveFiles.prototype) as LiveFiles;
	const startCopy = vi.spyOn(files, 'startCopy').mockResolvedValue({} as never);
	const url = new URL('https://console.example/buckets/one/copy');
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ key: 'a', etag: '"e"', to_bucket: 'two', to_key: 'b', ...body })
	});
	const event = { locals: { files }, params: { bucket: 'one' }, request, url };
	const answer = Promise.resolve(POST(event as unknown as Parameters<typeof POST>[0]));
	return { startCopy, answer };
}

it.each([{}, { confirm: '' }, { confirm: true }])(
	'starts no move without the ticked box: %j',
	async (confirm) => {
		const { startCopy, answer } = post({ move: true, token: 't', ...confirm });
		await expect(answer).rejects.toMatchObject({ status: 400 });
		expect(startCopy).not.toHaveBeenCalled();
	}
);

it.each([
	['a confirmed move', { move: true, token: 't', confirm: 'yes' }, 't'],
	['a move without a token', { move: true, confirm: 'yes' }, ''],
	['a copy', {}, null]
])('hands %s to the check in the file store', async (_, body, moveToken) => {
	const { startCopy, answer } = post(body);
	expect((await answer).status).toBe(200);
	expect(startCopy.mock.calls[0]![1]).toMatchObject({ moveToken });
});

function shown(unkept: string[]) {
	const data = {
		bucket: 'one',
		toBucket: 'two',
		toKey: 'b.txt',
		file: { key: 'in/a.txt', etag: '"e"', size: 3, unkept },
		token: 't',
		back: '/back',
		folder: '/folder'
	};
	return render(Page, { props: { data } as unknown as PageProps }).body;
}

it.each([
	[['cache-control', 'x-amz-meta-team'], true],
	[[], false]
])('names the headers a move loses: %j', (unkept, warns) => {
	run.done = null;
	const body = shown(unkept);
	expect(body).toContain('in/a.txt');
	expect(body).toContain('required');
	expect(body.includes('Stored headers will be lost')).toBe(warns);
	expect(body.includes('cache-control, x-amz-meta-team')).toBe(warns);
});

it.each([
	['moved', 'File moved'],
	['kept', 'File copied, original kept'],
	['copy-gone', 'Check both places.'],
	['unconfirmed', 'original not confirmed'],
	// An answer this page does not know, such as one of another console version.
	[null, 'original not confirmed']
])('says how a move ended: %s', (move, text) => {
	run.done = { bucket: 'two', key: 'b.txt', move };
	const body = shown([]);
	expect(body).toContain(text);
	expect(body.includes('File moved')).toBe(move === 'moved');
	expect(body.includes('It was stored at')).toBe(move !== 'copy-gone');
});
