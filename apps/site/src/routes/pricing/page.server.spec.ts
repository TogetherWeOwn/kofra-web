import { beforeEach, expect, it, vi } from 'vitest';
import { resetPriceCache } from '#lib/server/plans.js';
import { load } from './+page.server';

const workers = vi.hoisted(() => ({ env: {}, waitUntil: vi.fn() }));
vi.mock('cloudflare:workers', () => workers);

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
const PLANS = { fetch: async () => Response.json(list) };

beforeEach(() => resetPriceCache());

const render = async (env: Record<string, unknown>) => {
	workers.env = env;
	const setHeaders = vi.fn();
	const data = await load({
		request: new Request('https://kofra.app/pricing'),
		setHeaders,
		url: new URL('https://kofra.app/pricing')
	} as unknown as Parameters<typeof load>[0]);
	return { data, setHeaders };
};

it('never lets a browser or proxy keep an old price list', async () => {
	const { setHeaders } = await render({ PRICES_LIVE: 'true', PLANS });
	expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'no-cache' });
});

it('shows no prices and no plan sign-up until the release turns prices on', async () => {
	const { data } = await render({ PLANS, SIGNUP_LINKS: 'true' });
	expect(data).toMatchObject({ prices: null, signupLinks: false });
});

it("links plan sign-up only when the release turns it on, to this environment's console", async () => {
	expect((await render({ PRICES_LIVE: 'true', PLANS })).data).toMatchObject({
		prices: list,
		signupLinks: false
	});
	const origin = 'https://console.staging.kofra.example';
	const on = { PRICES_LIVE: 'true', PLANS, SIGNUP_LINKS: 'true', SIGNUP_ORIGIN: origin };
	expect((await render(on)).data).toMatchObject({ signupLinks: true, signupOrigin: origin });
});
