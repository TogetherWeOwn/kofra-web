import { describe, expect, it, vi } from 'vitest';
import { Kofra } from '@kofra/api';
import { openDemo } from './demo.js';
import { allDays, latestEvents, recentDays } from './lists.js';

const url = new URL('https://console.example/');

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

	/** A feed of `total` events served like the API: oldest first, never a null cursor, an empty page at the end. */
	function feed(total: number) {
		const cursors: (string | null)[] = [];
		const api = new Kofra({
			token: 'test',
			baseUrl: 'https://api.example.test',
			maxRetries: 0,
			fetch: async (input) => {
				const query = new URL(String(input)).searchParams;
				cursors.push(query.get('cursor'));
				const from = Number(query.get('cursor') ?? 0);
				const size = Math.max(0, Math.min(Number(query.get('limit')), total - from));
				const data = Array.from({ length: size }, (_, k) => ({
					id: `evt_${from + k + 1}`,
					type: 'key.created',
					created_at: new Date(Date.UTC(2026, 11, 1) + (from + k) * 1000).toISOString(),
					data: {}
				}));
				return Response.json({ data, next_cursor: String(from + size) });
			}
		});
		return { api, cursors };
	}

	it.each([0, 3, 1999, 2000])('lists the newest six of %i events, newest first', async (total) => {
		const { api, cursors } = feed(total);
		const ids = (await latestEvents(api, 6))?.map((e) => e.id);
		const newest = Array.from({ length: Math.min(6, total) }, (_, k) => `evt_${total - k}`);
		expect(ids).toEqual(newest);
		expect(cursors).toHaveLength(Math.ceil(total / 200) + 1);
	});

	it.each([2001, 2200])('says it cannot tell the newest of %i events', async (total) => {
		const { api, cursors } = feed(total);
		expect(await latestEvents(api, 6)).toBeNull();
		expect(cursors).toHaveLength(11);
	});
});
