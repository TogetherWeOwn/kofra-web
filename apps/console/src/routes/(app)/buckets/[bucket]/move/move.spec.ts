import { render } from 'svelte/server';
import { afterEach, expect, it, vi } from 'vitest';
import type { CopyRun } from '#lib/copy-run.svelte.js';
import { fileHref } from '#lib/links.js';
import { FileError } from '#lib/server/files.js';
import { LiveFiles } from '#lib/server/live-files.js';
import ErrorPage from '../../../../+error.svelte';
import { POST } from '../copy/+server.js';
import type { PageProps } from './$types';
import { load } from './+page.server.js';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
const page = vi.hoisted(() => ({ data: {}, status: 200, error: null as App.Error | null }));
vi.mock('$app/state', () => ({ page }));
const run = vi.hoisted(() => ({ done: null as object | null, real: null as object | null }));
vi.mock('#lib/copy-run.svelte.js', () => ({
	// Rendering ends with the page being left, which must not stop the run under test.
	CopyRun: function () {
		return Object.create(run.real ?? { done: run.done }, { leave: { value: () => {} } }) as object;
	}
}));
afterEach(() => {
	run.done = run.real = null;
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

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
	['kept', 'File copied, another file kept at the old name'],
	['copy-gone', 'Move not finished: check both places'],
	['unconfirmed', 'original not confirmed'],
	// An answer this page does not know, such as one of another console version.
	[null, 'original not confirmed']
])('says how a move ended: %s', (move, text) => {
	run.done = { bucket: 'two', key: 'b.txt', move };
	const body = shown([]);
	expect(body).toContain(text);
	expect(body.includes('File moved')).toBe(move === 'moved');
	expect(body.includes('It was stored at')).toBe(move === 'moved');
});

/** What no page may say once an answer of the last step was lost: the original can be gone. */
const ASSURANCES = /not moved|original (is|was) (still|kept|there|unchanged)|original kept/i;

it.each([
	[
		'is replaced or deleted',
		{ move: 'copy-gone' },
		'An earlier try may have deleted the original.'
	],
	['stays, and another file is at the old name', { move: 'kept' }, 'The original itself is gone'],
	['stays, and storage cannot say more', { move: 'unconfirmed' }, 'did not say whether it deleted']
])(
	'never says that the original is there after a lost answer, when the new file %s',
	async (_, last, says) => {
		vi.useFakeTimers();
		vi.stubGlobal('location', new URL('https://console.example/buckets/one/move'));
		const asked: string[] = [];
		let lost = true;
		vi.stubGlobal('fetch', async (url: string) => {
			const { pathname } = new URL(url, location.origin);
			asked.push(pathname);
			if (pathname.endsWith('/one/copy'))
				return Response.json({
					method: 'MULTIPART',
					part_url: 'https://console.example/buckets/two/upload/part?t=x',
					complete_url: 'https://console.example/buckets/two/upload/complete',
					abort_url: 'https://console.example/buckets/two/upload/abort',
					token: 'x',
					part_size: 10,
					part_count: 1
				});
			if (pathname.endsWith('/upload/copy')) return Response.json({ part: 1, etag: 'e' });
			// Storage did the last step, and deleted the original, but no answer arrives.
			if (lost) throw new TypeError('Failed to fetch');
			return Response.json(last);
		});
		const { CopyRun: Real } = await vi.importActual<{ CopyRun: typeof CopyRun }>(
			'#lib/copy-run.svelte.js'
		);
		const real = new Real();
		run.real = real;
		const move = { token: 't', confirm: true };
		const request = { bucket: 'one', key: 'a', etag: '"e"', toBucket: 'two', toKey: 'b', move };

		const first = real.run(request);
		expect(shown([])).not.toMatch(ASSURANCES);
		await vi.runAllTimersAsync();
		await first;
		const between = shown([]);
		expect(between).toContain('Not confirmed: The connection dropped.');
		expect(between).toContain('may be the only copy');
		expect(between).not.toMatch(ASSURANCES);

		lost = false;
		const before = asked.length;
		await real.run(request);
		const after = shown([]);
		expect(after).toContain(says);
		expect(after).not.toMatch(ASSURANCES);
		await vi.runAllTimersAsync();
		// The next try asks once, and the page does nothing else by itself.
		expect(asked.slice(before)).toEqual(['/buckets/two/upload/complete']);
		expect(asked).not.toContain('/buckets/two/upload/abort');
	}
);

it('says that nothing was moved while the last step was not yet asked for', async () => {
	vi.useFakeTimers();
	vi.stubGlobal('location', new URL('https://console.example/buckets/one/move'));
	vi.stubGlobal('fetch', async () => {
		throw new TypeError('Failed to fetch');
	});
	const { CopyRun: Real } = await vi.importActual<{ CopyRun: typeof CopyRun }>(
		'#lib/copy-run.svelte.js'
	);
	const real = new Real();
	run.real = real;
	const move = { token: 't', confirm: true };
	const done = real.run({
		bucket: 'one',
		key: 'a',
		etag: '"e"',
		toBucket: 'two',
		toKey: 'b',
		move
	});
	await vi.runAllTimersAsync();
	await done;
	expect(shown([])).toContain('Not moved: The connection dropped.');
	expect(shown([])).not.toContain('may be the only copy');
});

it('claims nothing about either file when storage no longer knows the copy, and links both', () => {
	// Storage answers so when the copy was replaced or deleted, and also after it was rebuilt, when
	// both files can be there, or the original can be gone since an earlier try.
	run.done = { bucket: 'two', key: 'b.txt', move: 'copy-gone' };
	const body = shown([]);
	expect(body).toContain('An earlier try may have deleted the original.');
	expect(body).not.toMatch(ASSURANCES);
	expect(body).not.toMatch(/new file is gone/i);
	expect(body).toContain(`href="${fileHref('two', 'b.txt')}"`);
	expect(body).toContain(`href="${fileHref('one', 'in/a.txt')}"`);
});

it('after Back to a move whose copy is there, links both files and says to delete neither', async () => {
	const confirmMove = async () => {
		throw new FileError(409, '"b.txt" already exists.', 'Choose another name.');
	};
	const url = new URL(
		'https://console.example/buckets/one/move?key=a.txt&to_bucket=two&to_key=b.txt'
	);
	const event = { locals: { files: { confirmMove } }, params: { bucket: 'one' }, url };
	const refused = await Promise.resolve(load(event as unknown as Parameters<typeof load>[0])).catch(
		(err: unknown) => err as { status: number; body: App.Error }
	);
	expect(refused).toMatchObject({ status: 409 });
	Object.assign(page, { status: 409, error: (refused as { body: App.Error }).body });
	const { body } = render(ErrorPage);
	expect(body).toContain('already exists.');
	expect(body).toContain('Choose another name.');
	for (const href of [fileHref('two', 'b.txt'), fileHref('one', 'a.txt')])
		expect(body).toContain(`href="${href}"`);
});

it('does not let a file of the same name pass for the original when a move is not confirmed', () => {
	run.done = { bucket: 'two', key: 'b.txt', move: 'unconfirmed' };
	const body = shown([]);
	expect(body).toContain('may be the only copy');
	expect(body).toContain('may be another file');
	expect(body).not.toContain('whether it is still there');
	// In a new tab, so this result and its warning stay open.
	for (const href of [fileHref('two', 'b.txt'), fileHref('one', 'in/a.txt')])
		expect(body).toMatch(
			new RegExp(`<a href="${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" target="_blank"`)
		);
});

it('links both places in a new tab while the last step has no answer', () => {
	run.real = { failure: 'The connection dropped.', unsure: true, busy: false, done: null };
	const body = shown([]);
	expect(body.match(/target="_blank"/g)).toHaveLength(2);
	expect(body).toContain(fileHref('two', 'b.txt'));
	expect(body).toContain(fileHref('one', 'in/a.txt'));
});
