import { expect, test } from '@playwright/test';

test.use({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });

test('billing FAQ explains download charges and links directly to Pricing', async ({
	page,
	request
}) => {
	await page.goto('/faq');
	const billing = page.getByRole('region', { name: 'Pricing and billing' });
	const question = billing.locator('summary').filter({
		hasText: 'Do downloads or API requests cost extra?'
	});
	await question.press('Enter');
	const answer =
		'API requests are free. Plans include a monthly download allowance. Extra downloads are charged per GB.';
	await expect(billing.getByText(answer)).toBeVisible();
	const pricing = billing.getByRole('link', { name: 'Pricing', exact: true });
	await pricing.press('Enter');
	await expect(page).toHaveURL('/pricing');
	await expect(page.getByRole('heading', { name: 'Pricing', exact: true })).toBeVisible();

	const direct = await request.get('/faq.md');
	const negotiated = await request.get('/faq', { headers: { Accept: 'text/markdown' } });
	await expect(direct).toBeOK();
	await expect(negotiated).toBeOK();
	const markdown = await direct.text();
	expect(await negotiated.text()).toBe(markdown);
	expect(markdown).toContain('[Pricing](https://kofra.app/pricing)');
	expect(markdown).toContain(answer);
});
