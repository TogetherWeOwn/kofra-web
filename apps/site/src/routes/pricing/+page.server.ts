import { env } from 'cloudflare:workers';
import { countStep, isBot, type FunnelDataset } from '#lib/server/funnel.js';
import { loadPriceList, type PlansService } from '#lib/server/plans.js';
import type { PageServerLoad } from './$types';

// Rendered per request: the live price list (when switched on) and the pricing_view count.
export const prerender = false;

type PricingEnv = { PRICES_LIVE?: string; PLANS?: PlansService; FUNNEL?: FunnelDataset };

export const load: PageServerLoad = async ({ request, setHeaders }) => {
	const vars = env as unknown as PricingEnv;
	if (request.method === 'GET' && !isBot(request.headers.get('user-agent')))
		countStep(vars.FUNNEL, 'pricing_view');
	// Prices can change with notice; never let a browser or proxy keep an old list.
	setHeaders({ 'cache-control': 'no-cache' });
	return { prices: vars.PRICES_LIVE === 'true' ? await loadPriceList(vars.PLANS) : null };
};
