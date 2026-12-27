import type { Page } from '@playwright/test';

/** Lets form posts through and drops every later read, as when the connection is lost right after. */
export async function dropReads(page: Page) {
	const reads = '**/*';
	await page.route(reads, (route) =>
		route.request().method() === 'POST' ? route.continue() : route.abort('connectionreset')
	);
	return () => page.unroute(reads);
}

/** Lets form posts and HTML reads through and drops only SvelteKit page-data reloads. */
export async function dropDataReads(page: Page) {
	const data = '**/__data.json*';
	await page.route(data, (route) => route.abort('connectionreset'));
	return () => page.unroute(data);
}
