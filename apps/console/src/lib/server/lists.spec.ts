import { describe, expect, it, vi } from 'vitest';
import { Kofra } from '@kofra/api';
import { openDemo } from './demo.js';
import { allDays, latestEvents, recentDays } from './lists.js';

const url = new URL('https://console.example/');

function eventAt(index: number) {
	return {
		id: `evt_${index}`,
		type: 'key.created',
		created_at: new Date(Date.UTC(2026, 11, 1) + (index - 1) * 1000).toISOString(),
		data: {}
	};
}

/** A feed of `total` events served like the API: oldest first, never a null cursor, an empty page at the end. */
function feed(total: number, maxPage = 200) {
	const cursors: (string | null)[] = [];
	const api = new Kofra({
		token: 'test',
		baseUrl: 'https://api.example.test',
		maxRetries: 0,
		fetch: async (input) => {
			const query = new URL(String(input)).searchParams;
			cursors.push(query.get('cursor'));
			const from = Number(query.get('cursor') ?? 0);
			const size = Math.max(0, Math.min(Number(query.get('limit')), maxPage, total - from));
			const data = Array.from({ length: size }, (_, k) => eventAt(from + k + 1));
			return Response.json({ data, next_cursor: String(from + size) });
		}
	});
	return { api, cursors };
}

interface ScriptedPage {
	size: number;
	next_cursor?: string | null;
}

function scriptedFeed(pages: readonly ScriptedPage[]) {
	const cursors: (string | null)[] = [];
	let call = 0;
	let nextId = 1;
	const api = new Kofra({
		token: 'test',
		baseUrl: 'https://api.example.test',
		maxRetries: 0,
		fetch: async (input) => {
			const query = new URL(String(input)).searchParams;
			cursors.push(query.get('cursor'));
			const spec = pages[call++] ?? { size: 0 };
			const data = Array.from({ length: spec.size }, () => eventAt(nextId++));
			const next_cursor = 'next_cursor' in spec ? spec.next_cursor : `c_${nextId - 1}`;
			return Response.json({ data, next_cursor });
		}
	});
	return { api, cursors };
}

describe('oldest-first lists', () => {
	it('reads the latest days and the whole history', async () => {
		vi.useFakeTimers({ now: new Date('2026-03-15T23:59:59.999Z'), toFake: ['Date'] });
		try {
			const { api } = openDemo(url, undefined);
			const days = await recentDays(api, 7);
			expect(days).toHaveLength(7);
			expect(days.at(-1)!.day).toBe('2026-03-15');
			expect((await allDays(api)).length).toBeGreaterThanOrEqual(30);
		} finally {
			vi.useRealTimers();
		}
	});

	it('returns the newest events first', async () => {
		const { api } = openDemo(url, undefined);
		await api.buckets.create({ body: { name: 'newest-one' } });
		const events = await latestEvents(api, 3);
		expect(events).toHaveLength(3);
		expect(events![0]!.data).toEqual({ bucket: 'newest-one' });
		expect(Date.parse(events![0]!.created_at)).toBeGreaterThanOrEqual(
			Date.parse(events![2]!.created_at)
		);
	});

	it.each([0, 3, 203, 1803, 1999, 2000])(
		'lists the newest six of %i events, newest first',
		async (total) => {
			const { api, cursors } = feed(total);
			const ids = (await latestEvents(api, 6))?.map((e) => e.id);
			const newest = Array.from({ length: Math.min(6, total) }, (_, k) => `evt_${total - k}`);
			expect(ids).toEqual(newest);
			expect(cursors).toHaveLength(Math.ceil(total / 200) + 1);
		}
	);

	it.each([2001, 2200])('says it cannot tell the newest of %i events', async (total) => {
		const { api, cursors } = feed(total);
		expect(await latestEvents(api, 6)).toBeNull();
		expect(cursors).toHaveLength(11);
	});

	it.each([
		{ label: 'short non-final pages followed by newer events', total: 70, maxPage: 50 },
		{ label: 'six events across three short pages', total: 6, maxPage: 2 },
		{ label: 'ten short pages confirmed by an empty eleventh call', total: 500, maxPage: 50 }
	])('keeps paging through $label until an empty page', async ({ total, maxPage }) => {
		const { api, cursors } = feed(total, maxPage);
		const ids = (await latestEvents(api, 6))?.map((e) => e.id);
		const newest = Array.from({ length: Math.min(6, total) }, (_, k) => `evt_${total - k}`);
		expect(ids).toEqual(newest);
		expect(cursors).toHaveLength(Math.ceil(total / maxPage) + 1);
	});

	it.each([
		{ label: '501 events across eleven short pages', total: 501, maxPage: 50 },
		{ label: '2,000 events across eleven short pages', total: 2000, maxPage: 199 }
	])(
		'reports incompleteness for $label when no empty page fits in the cap',
		async ({ total, maxPage }) => {
			const { api, cursors } = feed(total, maxPage);
			expect(await latestEvents(api, 6)).toBeNull();
			expect(cursors).toHaveLength(11);
		}
	);

	it('keeps paging across variable short pages and preserves the newest six across page seams', async () => {
		const { api, cursors } = scriptedFeed([
			{ size: 120, next_cursor: 'c1' },
			{ size: 40, next_cursor: 'c2' },
			{ size: 3, next_cursor: 'c3' },
			{ size: 0, next_cursor: 'c3' }
		]);
		const ids = (await latestEvents(api, 6))?.map((e) => e.id);
		expect(ids).toEqual(['evt_163', 'evt_162', 'evt_161', 'evt_160', 'evt_159', 'evt_158']);
		expect(cursors).toEqual([null, 'c1', 'c2', 'c3']);
	});

	it.each([
		{
			label: 'an empty string cursor on a non-empty page',
			pages: [{ size: 3, next_cursor: '' }],
			expectedCalls: 1
		},
		{
			label: 'a null cursor on a non-empty page',
			pages: [{ size: 3, next_cursor: null }],
			expectedCalls: 1
		},
		{
			label: 'a repeated cursor on a non-empty page even before an empty page',
			pages: [
				{ size: 2, next_cursor: 'c1' },
				{ size: 2, next_cursor: 'c1' },
				{ size: 0, next_cursor: 'c1' }
			],
			expectedCalls: 2
		},
		{
			label: 'a cursor cycle on non-empty pages even before an empty page',
			pages: [
				{ size: 2, next_cursor: 'c1' },
				{ size: 2, next_cursor: 'c2' },
				{ size: 2, next_cursor: 'c1' },
				{ size: 0, next_cursor: 'c1' }
			],
			expectedCalls: 3
		}
	])(
		'reports incompleteness on $label without observing a valid empty page',
		async ({ pages, expectedCalls }) => {
			const { api, cursors } = scriptedFeed(pages);
			expect(await latestEvents(api, 6)).toBeNull();
			expect(cursors).toHaveLength(expectedCalls);
		}
	);

	it.each([
		{
			label: 'zero call budget on an empty feed',
			total: 0,
			maxPage: 200,
			maxCalls: 0,
			ids: null,
			calls: 0
		},
		{
			label: 'one-call budget on an empty feed',
			total: 0,
			maxPage: 200,
			maxCalls: 1,
			ids: [],
			calls: 1
		},
		{
			label: 'one-call budget on a one-event feed',
			total: 1,
			maxPage: 200,
			maxCalls: 1,
			ids: null,
			calls: 1
		},
		{
			label: 'two-call budget on a one-event feed',
			total: 1,
			maxPage: 200,
			maxCalls: 2,
			ids: ['evt_1'],
			calls: 2
		},
		{
			label: 'two-call budget on two short pages',
			total: 2,
			maxPage: 1,
			maxCalls: 2,
			ids: null,
			calls: 2
		}
	])(
		'honors the page cap boundary for $label',
		async ({ total, maxPage, maxCalls, ids, calls }) => {
			const { api, cursors } = feed(total, maxPage);
			const result = await latestEvents(api, 6, maxCalls);
			expect(result?.map((e) => e.id) ?? null).toEqual(ids);
			expect(cursors).toHaveLength(calls);
		}
	);
});
