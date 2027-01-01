import { expect, test, type Page } from '@playwright/test';

// Exercise Kit's same-page navigation without a live workspace. The demo has no /start
// loader, so supply just the paid page node and keep the demo layout.
async function navigate(page: Page, path: string) {
	await page.evaluate((href) => {
		const link = document.createElement('a');
		link.href = href;
		document.body.appendChild(link);
		link.click();
		link.remove();
	}, path);
	await expect(page).toHaveURL(path);
}

test.beforeEach(async ({ page }) => {
	await page.route('**/start/__data.json*', async (route) => {
		const response = await route.fetch();
		const payload = await response.json();
		const bucket = new URL(route.request().url()).searchParams.get('bucket') ?? 'old-name';
		payload.nodes[payload.nodes.length - 1] = {
			type: 'data',
			data: [
				{ stage: 1, bucket: 2, resumed: 3, bucketHelp: 4 },
				'paid',
				bucket,
				bucket === 'old-name',
				'Lowercase letters.'
			],
			uses: { search_params: ['bucket'] }
		};
		await route.fulfill({ json: payload });
	});
	await page.goto('/');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await navigate(page, '/start?bucket=old-name');
	await expect(page.getByText('You started with old-name')).toBeVisible();
});

test('Back keeps the edited bucket and only offers to resume the matching name', async ({
	page
}) => {
	const input = page.getByLabel('Bucket name');
	const note = page.getByText('You started with');
	await navigate(page, '/start');
	await input.fill('typed-new');
	await page.goBack();
	await expect(page).toHaveURL('/start?bucket=old-name');
	await expect(input).toHaveValue('typed-new');
	await expect.soft(note).toHaveCount(0);
	await page.route('**/start?/provision', (route) => route.fulfill({ status: 204 }));
	const submitted = page.waitForRequest('**/start?/provision');
	await page.getByRole('button', { name: 'Create bucket and key' }).click();
	expect(new URLSearchParams((await submitted).postData() ?? '').get('bucket')).toBe('typed-new');
});

test('clearing and retrying after Forward updates the resume note', async ({ page }) => {
	const input = page.getByLabel('Bucket name');
	const note = page.getByText('You started with');
	await navigate(page, '/start');
	await input.fill('typed-new');
	await page.goBack();
	await expect(page).toHaveURL('/start?bucket=old-name');
	await page.goForward();
	await expect(page).toHaveURL('/start');
	await expect(input).toHaveValue('typed-new');
	await expect(note).toHaveCount(0);
	await input.fill('old-name');
	await expect(note).toBeVisible();
	await input.clear();
	await expect(input).toHaveValue('');
	await expect(note).toHaveCount(0);
	await input.fill('old-name');
	await expect(note).toBeVisible();
	await input.fill('typed-new');
	await expect(note).toHaveCount(0);
	await navigate(page, '/start?bucket=explicit-name');
	await expect(input).toHaveValue('typed-new');
});

test('a pristine bucket follows an explicit choice and Back', async ({ page }) => {
	const input = page.getByLabel('Bucket name');
	await navigate(page, '/start?bucket=explicit-name');
	await expect(input).toHaveValue('explicit-name');
	await expect(page.getByText('You started with')).toHaveCount(0);
	await page.goBack();
	await expect(input).toHaveValue('old-name');
	await expect(page.getByText('You started with old-name')).toBeVisible();
});
