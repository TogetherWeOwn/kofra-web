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
	const guide = page.getByRole('link', { name: 'View migration guide' });
	for (const [value, name, slug, config] of [
		['aws', 'AWS S3', 'aws-s3', 'provider = AWS'],
		['b2', 'Backblaze B2', 'backblaze-b2', '.backblazeb2.com'],
		['wasabi', 'Wasabi', 'wasabi', 'provider = Wasabi'],
		['r2', 'Cloudflare R2', 'cloudflare-r2', 'provider = Cloudflare'],
		['gcs', 'Google Cloud Storage', 'google-cloud-storage', 'type = google cloud storage']
	] as const) {
		await page.goto('/calculator');
		await provider.selectOption({ value, label: name });
		await expect(page.locator('#savings-status')).toContainText(
			'Savings require live Kofra pricing'
		);
		await expect(guide).toHaveAttribute('href', `/docs/migrate/${slug}`);
		await guide.click();
		await expect(page).toHaveURL(`/docs/migrate/${slug}`);
		const code = page.getByRole('main').locator('code');
		await expect(
			code.filter({ hasText: '[migration-source]' }).filter({ hasText: config })
		).toBeVisible();
		await expect(code.filter({ hasText: /^rclone copy .* --progress$/ })).toBeVisible();
		await expect(code.filter({ hasText: /^rclone copy .* --progress --dry-run$/ })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'AWS CLI alternative' })).toHaveCount(
			value === 'gcs' ? 0 : 1
		);
	}
});

test('updates monthly savings from the PAYG rates supplied to the browser', async ({ page }) => {
	// Substitute the calculator's server-rendered price data with a synthetic monthly plan.
	const payg = { perTB: 10, minimumMonthly: 15, downloadMultiple: 2, extraPerGB: 0.02 };
	await page.route('**/calculator', async (route) => {
		const response = await route.fetch();
		const html = await response.text();
		expect(html).toContain('data-payg="null"');
		await route.fulfill({
			response,
			body: html.replace('data-payg="null"', `data-payg='${JSON.stringify(payg)}'`)
		});
	});

	await page.goto('/calculator');
	const summary = page.locator('#savings-status');
	const provider = page.getByLabel('Current provider');
	await expect(summary).toContainText('$131.92 less per month than AWS S3');
	await provider.selectOption('b2');
	await expect(summary).toContainText('$15.32 more per month than Backblaze B2');

	await page.getByLabel('Average storage (TB)').fill('1');
	await page.getByLabel('Downloads (GB)').fill('2100');
	await expect(summary).toContainText('$10.12 more per month than Backblaze B2');
	await provider.selectOption('wasabi');
	await expect(summary).toContainText('No monthly estimate for Wasabi at this usage');
	await page.getByLabel('Average storage (TB)').fill('');
	await expect(summary).toContainText('Enter storage and downloads within the ranges shown.');
});

test('carries supported comparison providers into migration commands on request', async ({
	page
}) => {
	await page.goto('/calculator');
	const provider = page.getByLabel('Current provider');
	const source = page.getByLabel('Source provider');
	const shortcut = page.getByRole('button', { name: 'Get migration commands' });
	const rclone = page.locator('#command-rclone pre code');
	const aws = page.locator('#command-aws pre code');

	await page.getByLabel('Source bucket', { exact: true }).fill('example-source');
	await page.getByLabel('Kofra bucket').fill('example-destination');
	await provider.selectOption('b2');
	await expect(source).toHaveValue('aws');
	await shortcut.press('Enter');
	await expect(source).toBeFocused();
	await expect(source).toHaveValue('b2');
	await expect(rclone).toContainText('rclone copy "b2:example-source" "kofra:example-destination"');
	await expect(aws).toContainText('--profile b2');

	await provider.selectOption('wasabi');
	await shortcut.click();
	await expect(source).toHaveValue('wasabi');
	await expect(rclone).toContainText(
		'rclone copy "wasabi:example-source" "kofra:example-destination"'
	);
	await expect(aws).toContainText('--profile wasabi');

	await source.selectOption('b2');
	await page.getByLabel('Average storage (TB)').fill('7');
	await expect(source).toHaveValue('b2');
	await provider.selectOption('aws');
	await shortcut.click();
	await expect(source).toHaveValue('aws');
	await expect(rclone).toContainText(
		'rclone copy "aws:example-source" "kofra:example-destination"'
	);

	for (const [value, slug] of [
		['r2', 'cloudflare-r2'],
		['gcs', 'google-cloud-storage']
	] as const) {
		await provider.selectOption(value);
		await expect(shortcut).toBeHidden();
		await expect(source).toHaveValue('aws');
		await expect(page.getByRole('link', { name: 'View migration guide' })).toHaveAttribute(
			'href',
			`/docs/migrate/${slug}`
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
