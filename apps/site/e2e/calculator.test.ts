import { expect, test } from '@playwright/test';

test('compares monthly bills and refreshes estimates as usage changes', async ({ page }) => {
	await page.goto('/pricing');
	await page.locator('main').getByRole('link', { name: 'Storage cost calculator' }).click();
	await expect(
		page.getByText('Public list prices as of 2026-11-30', { exact: false })
	).toBeVisible();
	const storage = page.getByLabel('Average storage (TB)');
	const downloads = page.getByLabel('Downloads (GB)');
	const aws = page.getByRole('row', { name: /AWS S3 Standard/ });
	const wasabi = page.getByRole('row', { name: /Wasabi/ });
	const b2 = page.getByRole('row', { name: /Backblaze B2/ });
	const r2 = page.getByRole('row', { name: /Cloudflare R2/ });
	const gcs = page.getByRole('row', { name: /Google Cloud Storage/ });
	const kofra = page.getByRole('row', { name: /Kofra planned storage only/ });

	await expect(aws).toContainText('US region');
	await expect(b2).toContainText('$34.68');
	await expect(r2).toContainText('$74.85');
	await expect(gcs).toContainText('$192.79');
	await expect(kofra).toContainText('$37.45');
	await expect(page.getByText('It excludes the monthly minimum', { exact: false })).toBeVisible();
	const markdown = await page.request.get('/calculator.md');
	expect(await markdown.text()).toContain('| Kofra planned storage only | $37.45 |');

	await storage.fill('1');
	await downloads.fill('4000');
	await expect(wasabi).toContainText('Outside policy');
	await expect(b2).toContainText('$16.88');
	await expect(kofra).toContainText('$7.49');

	await storage.fill('');
	await expect(
		page.getByText('Enter storage and downloads within the ranges shown.')
	).toBeVisible();
	await expect(b2).toContainText('—');
	await expect(kofra).toContainText('—');

	await page.getByRole('main').getByRole('link', { name: 'Pricing', exact: true }).click();
	await expect(page).toHaveURL(/\/pricing$/);
	await expect(page.getByRole('heading', { name: 'Pricing', exact: true })).toBeVisible();
});

test('links each current provider to its prefilled migration guide', async ({ page }) => {
	const provider = page.getByLabel('Current provider');
	const guide = page.getByRole('link', { name: /Migration guide for/ });
	for (const [value, name, slug, config] of [
		['aws', 'AWS S3', 'aws-s3', 'provider = AWS'],
		['b2', 'Backblaze B2', 'backblaze-b2', '.backblazeb2.com'],
		['wasabi', 'Wasabi', 'wasabi', 'provider = Wasabi'],
		['r2', 'Cloudflare R2', 'cloudflare-r2', 'provider = Cloudflare'],
		['gcs', 'Google Cloud Storage', 'google-cloud-storage', 'type = google cloud storage']
	] as const) {
		await page.goto('/calculator');
		await provider.selectOption(value);
		await expect(page.locator('#savings-status')).toContainText(
			'when a Kofra pay-as-you-go estimate is available'
		);
		await expect(guide).toHaveText(`Migration guide for ${name}`);
		await guide.click();
		await expect(page).toHaveURL(`/docs/migrate/${slug}`);
		const code = page.getByRole('main').locator('code');
		await expect(
			code.filter({ hasText: '[migration-source]' }).filter({ hasText: config })
		).toBeVisible();
		await expect(code.filter({ hasText: 'rclone copy ' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'AWS CLI alternative' })).toHaveCount(
			value === 'gcs' ? 0 : 1
		);
	}
});

test('generates and copies commands for the selected source and buckets', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/docs/rclone');
	await page.locator('main').getByRole('link', { name: 'storage cost calculator' }).click();
	await expect(page).toHaveURL(/\/calculator#migration$/);
	const provider = page.getByLabel('Source provider');
	const source = page.getByLabel('Source bucket');
	const destination = page.getByLabel('Kofra bucket');
	const rclone = page.locator('#command-rclone pre code');
	const aws = page.locator('#command-aws pre code');
	const copy = page.getByRole('button', { name: 'Copy rclone commands' });

	await source.fill('old.bucket');
	await destination.fill('new-bucket');
	for (const option of ['aws', 'wasabi', 'b2']) {
		await provider.selectOption(option);
		await expect(rclone).toContainText(`rclone copy "${option}:old.bucket" "kofra:new-bucket"`);
		await expect(aws).toContainText(`--profile ${option} &&`);
		await expect(aws).toContainText('"s3://new-bucket/" --profile kofra');
	}

	await copy.click();
	await expect(page.getByText('Copied.', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		await rclone.textContent()
	);

	await source.fill('old;bucket');
	await expect(page.getByText('Enter valid bucket names to see your commands.')).toBeVisible();
	await expect(copy).toBeHidden();
	await source.fill('new-source');
	await expect(copy).toBeVisible();
	await expect(rclone).toContainText('b2:new-source');
});
