import { expect, test } from '@playwright/test';

test('the status page follows the launch switch', async ({ page }) => {
	const live = process.env.KOFRA_STATUS_LIVE === 'true';

	await page.goto('/');
	const link = page.getByRole('link', { name: 'Service status' });
	if (live) {
		await expect(link).toHaveAttribute('href', '/status');
	} else {
		await expect(link).toHaveCount(0);
	}

	const response = await page.goto('/status');
	expect(response?.status()).toBe(live ? 200 : 404);
	if (live) {
		expect(response?.headers()['cache-control']).toBe('no-store');
		await expect(page).toHaveTitle('Service status | Kofra');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Service status');
		await expect(page.locator('dt')).toHaveText(['Uploads', 'Downloads', 'Console', 'Billing']);
	}
});
