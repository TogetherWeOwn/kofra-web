import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPriceList, parsePriceList, PLANS_URL, resetPriceCache } from './plans.js';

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

	it.each([
		['another currency', { ...list, currency: 'eur' }],
		['no plans', { ...list, plans: [] }],
		['a zero price', { ...list, plans: [{ ...plan, amount: 0 }] }],
		['a negative minimum', { ...list, plans: [{ ...plan, minimum_monthly: -1 }] }],
		['a bad id', { ...list, plans: [{ ...plan, id: 'Storage plan' }] }],
		['an unknown interval', { ...list, plans: [{ ...plan, interval: 'week' }] }],
		['a duplicate plan', { ...list, plans: [plan, plan] }],
		['a string amount', { ...list, plans: [{ ...plan, amount: '6' }] }],
		['not an object', 'prices']
	])('refuses %s', (_, value) => {
		expect(parsePriceList(value)).toBeNull();
	});
});

describe('loadPriceList', () => {
	beforeEach(resetPriceCache);

	it('is off without the service', async () => {
		expect(await loadPriceList(undefined)).toBeNull();
	});

	it('reads and caches a good answer for five minutes', async () => {
		const s = service(list);
		expect(await loadPriceList(s, 0)).toEqual(list);
		expect(await loadPriceList(s, 299_000)).toEqual(list);
		expect(s.fetch).toHaveBeenCalledTimes(1);
		await loadPriceList(s, 301_000);
		expect(s.fetch).toHaveBeenCalledTimes(2);
	});

	it('shows no prices on an error status, bad JSON or a malformed list, and does not cache them', async () => {
		expect(await loadPriceList(service(list, { status: 404 }), 0)).toBeNull();
		expect(await loadPriceList(service('{', {}), 0)).toBeNull();
		const bad = service({ ...list, currency: 'eur' });
		expect(await loadPriceList(bad, 0)).toBeNull();
		expect(await loadPriceList(bad, 1)).toBeNull();
		expect(bad.fetch).toHaveBeenCalledTimes(2);
	});

	it('shows no prices when the service fails', async () => {
		const s = {
			fetch: vi.fn(async () => {
				throw new Error('timeout');
			})
		};
		expect(await loadPriceList(s, 0)).toBeNull();
	});
});
