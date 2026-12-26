import { expect, type Page, type Route } from '@playwright/test';

const IMMUTABLE_SCRIPTS = /\/_app\/immutable\/(?:entry|chunks|nodes)\//;

/** Opens a page and types into one or more fields before any of the page's own scripts have run. */
export async function typeEarly(
	page: Page,
	url: string,
	label: string | ReadonlyArray<readonly [string, string]>,
	text?: string
) {
	const fields = typeof label === 'string' ? [[label, text ?? ''] as const] : label;
	const typed = Promise.withResolvers<void>();
	const pending: Promise<void>[] = [];
	const hold = (route: Route) => {
		const done = typed.promise.then(() => route.continue());
		pending.push(done);
		return done;
	};
	await page.route(IMMUTABLE_SCRIPTS, hold);
	try {
		await page.goto(url, { waitUntil: 'commit' });
		await fields.reduce(
			(prev, [field, value]) =>
				prev.then(() => page.getByLabel(field, { exact: true }).fill(value)),
			Promise.resolve()
		);
		expect(pending.length).toBeGreaterThan(0);
		await expect(page.locator('html[data-ready]')).toHaveCount(0);
	} finally {
		typed.resolve();
		await Promise.allSettled(pending);
		await page.unroute(IMMUTABLE_SCRIPTS, hold);
	}
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
}
