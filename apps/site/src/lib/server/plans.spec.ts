import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	COLD_WAIT_MS,
	httpsOrigin,
	loadPriceList,
	parsePriceList,
	PLANS_URL,
	resetPriceCache
} from './plans.js';

const plan = {
	id: 'storage',
	label: 'Storage',
	amount: 6,
	first_term_amount: null,
	minimum_monthly: 1,
	founders_spots_left: null,
	interval: 'month',
	interval_count: 1,
	capacity_tb: null,
	downloads_tb: null
};
const list = { currency: 'usd', download_multiple: 3, extra_per_gb: 0.01, plans: [plan] };

const service = (body: unknown, init: ResponseInit = {}) => ({
	fetch: vi.fn(async (request: Request) => {
		expect(request.url).toBe(PLANS_URL);
		return new Response(typeof body === 'string' ? body : JSON.stringify(body), init);
	})
});

describe('parsePriceList', () => {
	it('accepts the API answer', () => {
		expect(parsePriceList(list)).toEqual(list);
	});

	it('accepts a label up to 100 characters, as the API does', () => {
		const long = { ...list, plans: [{ ...plan, label: 'L'.repeat(61) }] };
		expect(parsePriceList(long)?.plans[0]?.label).toHaveLength(61);
	});

	it.each([
		['another currency', { ...list, currency: 'eur' }],
		['no plans', { ...list, plans: [] }],
		['a zero price', { ...list, plans: [{ ...plan, amount: 0 }] }],
		['a negative minimum', { ...list, plans: [{ ...plan, minimum_monthly: -1 }] }],
		['a bad id', { ...list, plans: [{ ...plan, id: 'Storage plan' }] }],
		['a label over 100 characters', { ...list, plans: [{ ...plan, label: 'L'.repeat(101) }] }],
		['an unknown interval', { ...list, plans: [{ ...plan, interval: 'week' }] }],
		['a duplicate plan', { ...list, plans: [plan, plan] }],
		['a string amount', { ...list, plans: [{ ...plan, amount: '6' }] }],
		['not an object', 'prices']
	])('refuses %s', (_, value) => {
		expect(parsePriceList(value)).toBeNull();
	});
});

function edgeCache() {
	const store = new Map<string, Response>();
	const cache = {
		match: vi.fn(async (key: string) => store.get(key)?.clone()),
		put: vi.fn(async (key: string, response: Response) => void store.set(key, response)),
		delete: vi.fn(async (key: string) => store.delete(key))
	};
	return { cache, store, edge: { cache, key: 'https://kofra.app/plans-cache' } };
}

describe('loadPriceList', () => {
	beforeEach(resetPriceCache);

	it('is off without the service', async () => {
		expect(await loadPriceList(undefined)).toBeNull();
	});

	it('reads and caches a good answer for five minutes', async () => {
		const s = service(list);
		expect(await loadPriceList(s, { now: 0 })).toEqual(list);
		expect(await loadPriceList(s, { now: 299_000 })).toEqual(list);
		expect(s.fetch).toHaveBeenCalledTimes(1);
	});

	it('serves a list up to an hour old when its refresh is late, finishing it in the background', async () => {
		await loadPriceList(service(list), { now: 0 });
		let release!: () => void;
		const slow = {
			fetch: vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						release = () => resolve(new Response(JSON.stringify(list)));
					})
			)
		};
		const waitUntil = vi.fn();
		expect(await loadPriceList(slow, { now: 301_000, waitUntil, coldWaitMs: 20 })).toEqual(list);
		expect(waitUntil).toHaveBeenCalledOnce();
		release();
		await waitUntil.mock.calls[0]![0];
		expect(slow.fetch).toHaveBeenCalledOnce();
	});

	it('keeps a list up to an hour old through a failed refresh', async () => {
		await loadPriceList(service(list), { now: 0 });
		expect(await loadPriceList(service(list, { status: 503 }), { now: 301_000 })).toEqual(list);
	});

	it('drops every copy when the API answers 404 (self-serve off)', async () => {
		const { cache, edge, store } = edgeCache();
		await loadPriceList(service(list), { now: 0, edge });
		store.delete(edge.key);
		const off = service(list, { status: 404 });
		expect(await loadPriceList(off, { now: 301_000, edge })).toBeNull();
		expect(cache.delete).toHaveBeenCalledWith(edge.key);
		expect(store.has(`${edge.key}.off`)).toBe(true);
		expect(await loadPriceList(off, { now: 301_001, edge })).toBeNull();
		expect(off.fetch).toHaveBeenCalledOnce();
	});

	it('keeps no list after a 404 for a later failed refresh to fall back on', async () => {
		await loadPriceList(service(list), { now: 0 });
		expect(await loadPriceList(service(list, { status: 404 }), { now: 301_000 })).toBeNull();
		expect(await loadPriceList(service(list, { status: 503 }), { now: 301_001 })).toBeNull();
	});

	it('serves no prices from another isolate while the off marker is present', async () => {
		const { edge, store } = edgeCache();
		await loadPriceList(service(list), { now: 0, edge });
		store.set(`${edge.key}.off`, new Response('off'));
		const s = service(list);
		expect(await loadPriceList(s, { now: 1_000, edge })).toBeNull();
		expect(s.fetch).not.toHaveBeenCalled();
		store.delete(`${edge.key}.off`);
		store.delete(edge.key);
		expect(await loadPriceList(s, { now: 2_000, edge })).toEqual(list);
	});

	it('falls back within the budget when the off-marker lookup stalls, even with fresh prices', async () => {
		const { cache, edge } = edgeCache();
		await loadPriceList(service(list), { now: 0, edge });
		const marker = Promise.withResolvers<undefined>();
		cache.match.mockReturnValueOnce(marker.promise);
		const s = service(list);
		const result = vi.fn();
		vi.useFakeTimers();
		const loading = loadPriceList(s, { now: 1_000, edge }).then(result);
		try {
			await vi.advanceTimersByTimeAsync(COLD_WAIT_MS);
			expect(result).toHaveBeenCalledExactlyOnceWith(null);
			expect(s.fetch).not.toHaveBeenCalled();

			const unavailable = service(null, { status: 503 });
			expect(await loadPriceList(unavailable, { now: 301_000, edge })).toEqual(list);
			expect(unavailable.fetch).toHaveBeenCalledOnce();
		} finally {
			marker.resolve(undefined);
			await loading;
			vi.useRealTimers();
		}
	});

	it('shares one response budget between the off-marker lookup and the refresh', async () => {
		const { cache, edge } = edgeCache();
		const marker = Promise.withResolvers<undefined>();
		const response = Promise.withResolvers<Response>();
		cache.match.mockReturnValueOnce(marker.promise);
		const s = { fetch: vi.fn(() => response.promise) };
		const waitUntil = vi.fn();
		const result = vi.fn();
		vi.useFakeTimers();
		const loading = loadPriceList(s, { now: 0, edge, waitUntil }).then(result);
		try {
			await vi.advanceTimersByTimeAsync(COLD_WAIT_MS - 50);
			marker.resolve(undefined);
			await vi.advanceTimersByTimeAsync(50);
			expect(s.fetch).toHaveBeenCalledOnce();
			expect(result).toHaveBeenCalledExactlyOnceWith(null);
			expect(waitUntil).toHaveBeenCalledOnce();
			response.resolve(new Response(JSON.stringify(list)));
			expect(await waitUntil.mock.calls[0]![0]).toEqual(list);
			expect(await loadPriceList(s, { now: 1, edge })).toEqual(list);
		} finally {
			marker.resolve(undefined);
			response.resolve(new Response(JSON.stringify(list)));
			await loading;
			vi.useRealTimers();
		}
	});

	it('keeps the original fetch time when the shared copy fills an isolate', async () => {
		const { edge } = edgeCache();
		await loadPriceList(service(list), { now: 0, edge });
		resetPriceCache();
		const s = service(list);
		expect(await loadPriceList(s, { now: 200_000, edge })).toEqual(list);
		expect(s.fetch).not.toHaveBeenCalled();
		await loadPriceList(s, { now: 301_000, edge });
		expect(s.fetch).toHaveBeenCalledOnce();
	});

	it('checks the API when a late write outlives the shared off marker', async () => {
		const { edge, store } = edgeCache();
		const waitUntil = vi.fn();
		const publish = Promise.withResolvers<void>();
		edge.cache.put.mockImplementationOnce(async (key, response) => {
			await publish.promise;
			store.set(key, response);
		});
		try {
			await loadPriceList(service(list), { now: 0, edge, waitUntil });
			resetPriceCache();
			const off = service(null, { status: 404 });
			expect(await loadPriceList(off, { now: 1_000, edge })).toBeNull();
			publish.resolve();
			await waitUntil.mock.calls[0]![0];

			expect(store.has(edge.key)).toBe(true);
			expect(await loadPriceList(off, { now: 2_000, edge })).toBeNull();
			store.delete(`${edge.key}.off`);
			resetPriceCache();
			expect(await loadPriceList(off, { now: 301_001, edge })).toBeNull();
			expect(off.fetch).toHaveBeenCalledTimes(2);
		} finally {
			publish.resolve();
		}
	});

	it('returns validated prices while the shared cache write is still pending', async () => {
		const { cache, edge, store } = edgeCache();
		const started = Promise.withResolvers<void>();
		const write = Promise.withResolvers<void>();
		cache.put.mockImplementationOnce(async (key, response) => {
			started.resolve();
			await write.promise;
			store.set(key, response);
		});
		const waitUntil = vi.fn();
		const result = vi.fn();
		vi.useFakeTimers();
		const loading = loadPriceList(service(list), {
			now: 0,
			edge,
			waitUntil,
			coldWaitMs: 10_000
		}).then(result);
		await started.promise;
		try {
			await vi.advanceTimersByTimeAsync(0);
			expect(result).toHaveBeenCalledExactlyOnceWith(list);
			expect(store.has(edge.key)).toBe(false);
			expect(waitUntil).toHaveBeenCalledOnce();
		} finally {
			write.resolve();
			await loading;
			vi.useRealTimers();
		}
		await waitUntil.mock.calls[0]![0];
		expect(store.has(edge.key)).toBe(true);
	});

	it('waits at most the cold budget, then finishes the refresh in the background', async () => {
		let release!: () => void;
		const slow = {
			fetch: vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						release = () => resolve(new Response(JSON.stringify(list)));
					})
			)
		};
		const waitUntil = vi.fn();
		const result = vi.fn();
		vi.useFakeTimers();
		const loading = loadPriceList(slow, { now: 0, waitUntil, coldWaitMs: 20 }).then(result);
		try {
			await vi.advanceTimersByTimeAsync(19);
			expect(result).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(1);
			expect(result).toHaveBeenCalledExactlyOnceWith(null);
		} finally {
			release();
			await loading;
			vi.useRealTimers();
		}
		expect(waitUntil).toHaveBeenCalledOnce();
		expect(await waitUntil.mock.calls[0]![0]).toEqual(list);
		expect(await loadPriceList(slow, { now: 1 })).toEqual(list);
		expect(slow.fetch).toHaveBeenCalledTimes(1);
	});

	it('shows no prices on an error status, bad JSON or a malformed list, and does not cache them', async () => {
		expect(await loadPriceList(service(list, { status: 404 }), { now: 0 })).toBeNull();
		expect(await loadPriceList(service('{', {}), { now: 0 })).toBeNull();
		const bad = service({ ...list, currency: 'eur' });
		expect(await loadPriceList(bad, { now: 0 })).toBeNull();
		expect(await loadPriceList(bad, { now: 1 })).toBeNull();
		expect(bad.fetch).toHaveBeenCalledTimes(2);
	});

	it('stops reading a body past 64 KiB', async () => {
		let pulled = 0;
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulled += 1;
				controller.enqueue(new Uint8Array(16 * 1024).fill(32));
			}
		});
		const s = { fetch: vi.fn(async () => new Response(body)) };
		expect(await loadPriceList(s, { now: 0 })).toBeNull();
		expect(pulled).toBeLessThan(10);
	});

	it('shows no prices when the service fails', async () => {
		const s = {
			fetch: vi.fn(async () => {
				throw new Error('timeout');
			})
		};
		expect(await loadPriceList(s, { now: 0 })).toBeNull();
	});

	it('starts warm from the shared cache and fills it', async () => {
		const store = new Map<string, Response>();
		const cache = {
			match: vi.fn(async (key: string) => store.get(key)?.clone()),
			put: vi.fn(async (key: string, response: Response) => void store.set(key, response)),
			delete: vi.fn(async (key: string) => store.delete(key))
		};
		const edge = { cache, key: 'https://kofra.app/plans-cache' };
		const s = service(list);
		expect(await loadPriceList(s, { now: 0, edge })).toEqual(list);
		expect(cache.put).toHaveBeenCalledOnce();
		resetPriceCache();
		const other = service(list);
		expect(await loadPriceList(other, { now: 0, edge })).toEqual(list);
		expect(other.fetch).not.toHaveBeenCalled();
	});
});

describe('httpsOrigin', () => {
	it('accepts an https origin only', () => {
		expect(httpsOrigin('https://console.kofra.app')).toBe('https://console.kofra.app');
		expect(httpsOrigin('https://console-staging.example.test')).toBe(
			'https://console-staging.example.test'
		);
		for (const bad of [
			undefined,
			'',
			'http://console.kofra.app',
			'https://console.kofra.app/',
			'https://console.kofra.app/signup',
			'https://u:p@console.kofra.app',
			'javascript:alert(1)'
		])
			expect(httpsOrigin(bad)).toBeNull();
	});
});
