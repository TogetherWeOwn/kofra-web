import * as workers from 'cloudflare:workers';
import { countStep, isBot, type FunnelDataset } from '#lib/server/funnel.js';
import {
	httpsOrigin,
	loadPriceList,
	type EdgeCache,
	type PlansService
} from '#lib/server/plans.js';
import { CONSOLE_ORIGIN } from '#lib/site.js';
import type { PageServerLoad } from './$types';

// Rendered per request: the live price list (when switched on) and the pricing_view count.
export const prerender = false;

type PricingEnv = {
	PRICES_LIVE?: string;
	SIGNUP_LINKS?: string;
	SIGNUP_ORIGIN?: string;
	PLANS?: PlansService;
	FUNNEL?: FunnelDataset;
};

/** Keeps a background refresh alive after the page is sent (a no-op where unsupported). */
const waitUntil = (promise: Promise<unknown>) =>
	(workers as { waitUntil?: (p: Promise<unknown>) => void }).waitUntil?.(promise);

/** Cloudflare's shared cache in this data centre, when the runtime has one. */
const edgeCache = () =>
	(globalThis as { caches?: { default?: EdgeCache } }).caches?.default ?? null;

export const load: PageServerLoad = async ({ request, setHeaders, url }) => {
	const vars = workers.env as unknown as PricingEnv;
	if (request.method === 'GET' && !isBot(request.headers.get('user-agent')))
		countStep(vars.FUNNEL, 'pricing_view');
	// Prices can change with notice; never let a browser or proxy keep an old list.
	setHeaders({ 'cache-control': 'no-cache' });
	const cache = edgeCache();
	const prices =
		vars.PRICES_LIVE === 'true'
			? await loadPriceList(vars.PLANS, {
					waitUntil,
					...(cache && { edge: { cache, key: `${url.origin}/_plans/v1.json` } })
				})
			: null;
	// Plan buttons link the console sign-up only when the release turns them on, on the
	// console of this environment.
	return {
		prices,
		signupLinks: prices !== null && vars.SIGNUP_LINKS === 'true',
		signupOrigin: httpsOrigin(vars.SIGNUP_ORIGIN) ?? CONSOLE_ORIGIN
	};
};
