import { paygRates } from '#lib/pages/calculator.js';
import { publicPrices } from '#lib/server/public-prices.js';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ setHeaders, url }) => {
	setHeaders({ 'cache-control': 'no-cache' });
	const prices = await publicPrices(url);
	return { payg: paygRates(prices), cataloguePublished: prices !== null };
};
