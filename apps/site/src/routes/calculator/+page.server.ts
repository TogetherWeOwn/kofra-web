import { paygRates } from '#lib/pages/calculator.js';
import { publicPrices } from '#lib/server/public-prices.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ setHeaders, url }) => {
	setHeaders({ 'cache-control': 'no-cache' });
	return { payg: paygRates(await publicPrices(url)) };
};
