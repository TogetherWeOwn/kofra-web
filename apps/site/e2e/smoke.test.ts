import { expect, test } from '@playwright/test';
import seller from '../../../packages/billing-policy/seller-defaults.json' with { type: 'json' };

test('home page renders and is not indexable', async ({ page }) => {
	const response = await page.goto('/');
	expect(response?.status()).toBe(200);
	expect(response?.headers()['x-robots-tag']).toBe('noindex');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(
		'S3-compatible cloud storage for backups, media and archives'
	);
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
});

test('the site footer links to the operator and support contact', async ({ page }) => {
	await page.goto('/');
	const footer = page.getByRole('contentinfo');
	await expect(footer.getByText(/^©/u)).toHaveText(
		`© ${seller.COPYRIGHT_YEAR} ${seller.SELLER_LEGAL_NAME}`
	);
	await footer.getByRole('link', { name: 'Support' }).click();
	await expect(page.getByRole('main')).toContainText(seller.SELLER_LEGAL_NAME);
	await expect(page.getByRole('link', { name: seller.SUPPORT_EMAIL })).toHaveAttribute(
		'href',
		`mailto:${seller.SUPPORT_EMAIL}`
	);
});

test('S3 errors link to safe support instructions in HTML and Markdown', async ({
	page,
	request
}) => {
	await page.goto('/docs/s3-compatibility#errors');
	const main = page.getByRole('main');
	await main.getByRole('link', { name: 'S3 request reference' }).click();
	await expect(page).toHaveURL('/support#s3-request-reference');
	await expect(main.locator('#s3-request-reference')).toBeVisible();
	await expect(main).toContainText('x-amz-request-id');
	await expect(main).toContainText('Never share credentials');
	await main.getByRole('link', { name: 'S3 connection settings' }).click();
	await expect(page).toHaveURL('/docs#settings');
	await expect(main.locator('#settings')).toBeVisible();

	const errors = await request.get('/docs/s3-compatibility.md');
	await expect(errors).toBeOK();
	expect(await errors.text()).toContain(
		'[S3 request reference](https://kofra.app/support#s3-request-reference)'
	);
	const support = await request.get('/support.md');
	const negotiated = await request.get('/support', { headers: { Accept: 'text/markdown' } });
	await expect(support).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await support.text();
	expect(await negotiated.text()).toBe(markdown);
	expect(markdown).toContain('[S3 connection settings](https://kofra.app/docs#settings)');
	expect(markdown).toContain('`x-amz-request-id`');
	expect(markdown).toContain('Never share credentials');
});

test('the site footer links to the Built on Kofra benchmarks', async ({ page }) => {
	await page.goto('/');
	const link = page.getByRole('contentinfo').getByRole('link', { name: 'Benchmarks' });
	await expect(link).toHaveAttribute('href', '/benchmarks');
	await link.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Built on Kofra');
	await expect(page.getByRole('heading', { name: 'Riaklo Mail' })).toBeVisible();
});

test('benchmarks and pricing link to each other in page content and Markdown', async ({
	page,
	request
}) => {
	await page.goto('/benchmarks');
	const main = page.getByRole('main');
	await main.getByRole('link', { name: 'Pricing', exact: true }).click();
	await expect(page).toHaveURL('/pricing');
	await expect(main.getByRole('link', { name: 'Get early access' })).toHaveAttribute(
		'href',
		'/early-access'
	);
	await main.getByRole('link', { name: 'Benchmarks', exact: true }).click();
	await expect(page).toHaveURL('/benchmarks');
	await expect(main.getByRole('heading', { name: 'Built on Kofra' })).toBeVisible();

	const benchmarks = await request.get('/benchmarks.md');
	const pricing = await request.get('/pricing.md');
	await expect(benchmarks).toBeOK();
	await expect(pricing).toBeOK();
	expect(await benchmarks.text()).toContain('[Pricing](https://kofra.app/pricing)');
	expect(await pricing.text()).toContain('[Benchmarks](https://kofra.app/benchmarks)');
});

test('static assets are not indexable', async ({ page, request }) => {
	await page.goto('/');
	const src = await page
		.locator('link[href*="/_app/immutable/"], script[src*="/_app/immutable/"]')
		.first()
		.evaluate((el) => el.getAttribute('href') ?? el.getAttribute('src'));
	expect(src).toBeTruthy();
	const asset = await request.get(new URL(src!, page.url()).href);
	expect(asset.status()).toBe(200);
	expect(asset.headers()['x-robots-tag']).toContain('noindex');
});

// Until launch (KOFRA_INDEXABLE unset) nothing may be crawled, and robots.txt
// itself carries the noindex header from the root _headers rule.
test('robots.txt disallows crawling before launch and is not indexable', async ({ request }) => {
	const response = await request.get('/robots.txt');
	expect(response.status()).toBe(200);
	expect(await response.text()).toBe('User-agent: *\nDisallow: /\n');
	expect(response.headers()['x-robots-tag']).toContain('noindex');
});

test('unknown paths return the 404 page with the site headers', async ({ page }) => {
	const response = await page.goto('/this-path-does-not-exist');
	expect(response?.status()).toBe(404);
	expect(response?.headers()['x-robots-tag']).toContain('noindex');
	expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});
