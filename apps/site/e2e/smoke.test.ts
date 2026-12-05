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

test('homepage leads to pricing until signup opens', async ({ page, request }) => {
	await page.goto('/');
	const createAccount = page
		.getByRole('contentinfo')
		.getByRole('link', { name: 'Create account', exact: true });
	const signupOpen = (await createAccount.count()) === 1;
	const pricing = { label: 'View pricing', href: '/pricing' };
	const account = signupOpen
		? { label: 'Create account', href: 'https://console.kofra.app/signup' }
		: { label: 'Get early access', href: '/early-access' };
	const actions = signupOpen ? [account, pricing] : [pricing, account];
	const links = page.locator('.hero .cta-row').getByRole('link');
	await expect(links).toHaveText(actions.map(({ label }) => label));
	for (const [index, { href }] of actions.entries()) {
		await expect(links.nth(index)).toHaveAttribute('href', href);
	}
	await expect(page.getByText('Plan prices will be announced before purchases open.')).toHaveCount(
		0
	);

	const twin = await request.get('/index.md');
	const negotiated = await request.get('/', { headers: { Accept: 'text/markdown' } });
	await expect(twin).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await twin.text();
	expect(await negotiated.text()).toBe(markdown);
	expect(markdown).toContain(
		actions
			.map(({ label, href }) => `[${label}](${new URL(href, 'https://kofra.app')})`)
			.join(' · ')
	);
	expect(markdown).not.toContain('Plan prices will be announced before purchases open.');

	await links.filter({ hasText: 'View pricing' }).click();
	await expect(page).toHaveURL('/pricing');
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

test('the first bucket instructions link to account access and pricing', async ({
	page,
	request
}) => {
	await page.goto('/docs#start');
	const main = page.getByRole('main');
	await expect(main.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute(
		'href',
		'https://console.kofra.app/sign-in'
	);
	await expect(main.getByRole('link', { name: 'View pricing' })).toHaveAttribute(
		'href',
		'/pricing'
	);
	await expect(
		main.getByText('A paid plan or initial payment is required before uploading.', { exact: false })
	).toBeVisible();
	await main.getByRole('link', { name: 'Get early access' }).click();
	await expect(page).toHaveURL('/early-access');

	const docs = await request.get('/docs.md');
	await expect(docs).toBeOK();
	const markdown = await docs.text();
	const setup = markdown.split('## Before you start\n')[1]?.split('\n## ')[0];
	expect(setup).toContain('[Get early access](https://kofra.app/early-access)');
	expect(setup).toContain('[Sign in](https://console.kofra.app/sign-in)');
	expect(setup).toContain('[View pricing](https://kofra.app/pricing)');
});

test('pricing explains the first pay-as-you-go payment in HTML and Markdown', async ({
	page,
	request
}) => {
	const accountLink =
		process.env.KOFRA_SIGNUP_OPEN === 'true'
			? { name: 'Create account', href: 'https://console.kofra.app/signup' }
			: { name: 'Get early access', href: '/early-access' };
	await page.goto('/pricing');
	const start = page.getByRole('region', { name: 'Start with pay-as-you-go' });
	await expect(start.getByRole('link', { name: accountLink.name, exact: true })).toHaveAttribute(
		'href',
		accountLink.href
	);
	await expect(start.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
		'href',
		'https://console.kofra.app/sign-in'
	);
	await expect(start.getByRole('listitem')).toHaveText([
		'Choose a pay-as-you-go plan during setup or under Billing in your workspace.',
		'Review the monthly minimum in Kofra and the total due today in Stripe Checkout before you pay.',
		'Return to Kofra and wait for payment confirmation before uploading.'
	]);

	const twin = await request.get('/pricing.md');
	const negotiated = await request.get('/pricing', { headers: { Accept: 'text/markdown' } });
	await expect(twin).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await twin.text();
	expect(await negotiated.text()).toBe(markdown);
	const guide = markdown.split('## Start with pay-as-you-go\n')[1]?.split('\n## ')[0];
	const markdownHref = new URL(accountLink.href, 'https://kofra.app').href;
	expect(guide).toContain(`[${accountLink.name}](${markdownHref})`);
	expect(guide).toContain('[Sign in](https://console.kofra.app/sign-in)');
	expect(guide).toContain('3. Return to Kofra and wait for payment confirmation before uploading.');
});

test('pricing compares the two storage models and links to the calculator', async ({
	page,
	request
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/pricing');
	const comparison = page.getByRole('region', { name: 'Which storage plan fits?' });
	const table = comparison.getByRole('table', {
		name: 'Pay-as-you-go and prepaid capacity compared'
	});
	await expect(table.getByRole('columnheader')).toHaveText([
		'What to compare',
		'Pay-as-you-go',
		'Prepaid capacity'
	]);
	const payment = table
		.getByRole('row')
		.filter({ has: page.getByRole('rowheader', { name: 'Payment' }) });
	await expect(payment.getByRole('cell')).toHaveText([
		'Billed monthly. Check the plan for a minimum.',
		'Paid up front for each term'
	]);
	const tableRegion = comparison.getByRole('region', {
		name: 'Pay-as-you-go and prepaid capacity compared'
	});
	await tableRegion.focus();
	await expect(tableRegion).toBeFocused();
	await page.keyboard.press('Tab');
	const calculator = comparison.getByRole('link', { name: 'storage cost calculator' });
	await expect(calculator).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/calculator');

	const twin = await request.get('/pricing.md');
	const negotiated = await request.get('/pricing', { headers: { Accept: 'text/markdown' } });
	await expect(twin).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await twin.text();
	expect(await negotiated.text()).toBe(markdown);
	expect(markdown).toContain(
		'| Payment | Billed monthly. Check the plan for a minimum. | Paid up front for each term |'
	);
	expect(markdown).toContain('[storage cost calculator](https://kofra.app/calculator)');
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
