import type { Page } from '@playwright/test';

/** Opens a page and types into a field before any of the page's own scripts have run. */
export async function typeEarly(page: Page, url: string, label: string, text: string) {
	const typed = Promise.withResolvers<void>();
	await page.route(/\/_app\/immutable\/(?:entry|chunks|nodes)\//, async (route) => {
		await typed.promise;
		await route.continue();
	});
	await page.goto(url, { waitUntil: 'commit' });
	await page.getByLabel(label, { exact: true }).fill(text);
	typed.resolve();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
}
