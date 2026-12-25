import type { Page } from '@playwright/test';

/** Lets form posts through and drops every later read, as when the connection is lost right after. */
export async function dropReads(page: Page) {
	const reads = '**/*';
	await page.route(reads, (route) =>
		route.request().method() === 'POST' ? route.continue() : route.abort('connectionreset')
	);
	return () => page.unroute(reads);
}
