import type { Page } from '@playwright/test';

/** Remove the sample buckets to exercise the flow for a new workspace. */
export async function emptyDemoBuckets(page: Page, origin: string) {
	await page.context().addCookies([
		{
			name: 'kofra-demo',
			value: Buffer.from(
				JSON.stringify({
					v: 1,
					b: [],
					xb: ['backups', 'family-photos', 'projects', 'media-archive', 'shared-docs'],
					k: [],
					xk: [],
					o: [],
					d: 0
				})
			).toString('base64url'),
			url: origin
		}
	]);
}
