import * as workers from 'cloudflare:workers';
import { countStep, isBot, type FunnelDataset } from '#lib/server/funnel.js';
import { httpsOrigin } from '#lib/server/plans.js';
import { publicPrices } from '#lib/server/public-prices.js';
import { CONSOLE_ORIGIN } from '#lib/site.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

type PricingEnv = {
	SIGNUP_LINKS?: string;
	SIGNUP_ORIGIN?: string;
	FUNNEL?: FunnelDataset;
};

export const load: PageServerLoad = async ({ request, setHeaders, url }) => {
	const vars = workers.env as unknown as PricingEnv;
	if (request.method === 'GET' && !isBot(request.headers.get('user-agent')))
		countStep(vars.FUNNEL, 'pricing_view');
	setHeaders({ 'cache-control': 'no-cache' });
	const prices = await publicPrices(url);
	return {
		prices,
		signupLinks: prices !== null && vars.SIGNUP_LINKS === 'true',
		signupOrigin: httpsOrigin(vars.SIGNUP_ORIGIN) ?? CONSOLE_ORIGIN
	};
};
