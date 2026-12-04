import * as workers from 'cloudflare:workers';
import { loadPriceList, type EdgeCache, type PlansService } from './plans.js';

/** Use the same publication switch, cache and background refresh across public pages. */
export function publicPrices(url: URL) {
	const env = workers.env as unknown as { PRICES_LIVE?: string; PLANS?: PlansService };
	if (env.PRICES_LIVE !== 'true') return null;
	const cache = (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;
	return loadPriceList(env.PLANS, {
		waitUntil: (promise) =>
			(workers as { waitUntil?: (p: Promise<unknown>) => void }).waitUntil?.(promise),
		...(cache && { edge: { cache, key: `${url.origin}/_plans/v1.json` } })
	});
}
