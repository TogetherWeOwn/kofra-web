import { expect, test, type Page, type Route } from '@playwright/test';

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

const retry = 'The bucket and key were not created. Try again.';

async function failProvision(route: Route, bucket: string) {
	// Match the native and enhanced responses so this fixture also runs before enhancement.
	if (route.request().isNavigationRequest()) {
		await route.fulfill({
			status: 409,
			contentType: 'text/html',
			body: `<div role="alert"><p>That did not work</p><p>${retry}</p></div>
				<label for="bucket">Bucket name</label>
				<input id="bucket" value="${bucket}">`
		});
		return;
	}
	await route.fulfill({
		status: 409,
		json: {
			type: 'failure',
			status: 409,
			data: JSON.stringify([{ bucket: 1, provisionBlocked: 2 }, bucket, true])
		}
	});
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
	await page.route('**/start?/provision', (route) => failProvision(route, 'typed-new'));
	const submitted = page.waitForRequest('**/start?/provision');
	await page.getByRole('button', { name: 'Create bucket and key' }).click();
	expect(new URLSearchParams((await submitted).postData() ?? '').get('bucket')).toBe('typed-new');
	await expect(page.getByRole('alert').getByText(retry, { exact: true })).toBeVisible();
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

test('a late provision failure keeps a bucket edited after Back', async ({ page }) => {
	const input = page.getByLabel('Bucket name');
	await navigate(page, '/start?bucket=explicit-name');
	await page.goBack();
	await expect(input).toHaveValue('old-name');

	const release = Promise.withResolvers<void>();
	await page.route('**/start?/provision', async (route) => {
		await release.promise;
		await failProvision(route, 'old-name');
	});

	const submitted = page.waitForRequest('**/start?/provision');
	await input.evaluate((field: HTMLInputElement) => {
		field.form!.requestSubmit();
		field.value = 'post-back-edit';
		field.dispatchEvent(new Event('input', { bubbles: true }));
	});
	expect(new URLSearchParams((await submitted).postData() ?? '').get('bucket')).toBe('old-name');
	release.resolve();
	await expect(page.getByRole('alert').getByText(retry, { exact: true })).toBeVisible();
	await expect(input).toHaveValue('post-back-edit');
});

test('Back supersedes a pending provision reply', async ({ page }) => {
	await navigate(page, '/start?bucket=explicit-name');
	const release = Promise.withResolvers<void>();
	const provision = '**/start?/provision';
	await page.route(provision, async (route) => {
		await release.promise;
		await failProvision(route, 'explicit-name');
	});

	const submitted = page.waitForRequest(provision);
	const button = page.getByRole('button', { name: 'Create bucket and key' });
	await button.click();
	await submitted;
	await page.goBack();

	const input = page.getByLabel('Bucket name');
	await expect(input).toHaveValue('old-name');
	await input.fill('post-back-edit');
	const received = page.waitForResponse(provision);
	release.resolve();
	await received;
	await expect(button).not.toHaveAttribute('aria-disabled', 'true');
	await expect(page.getByRole('alert')).toHaveCount(0);
	await expect(input).toHaveValue('post-back-edit');
});
