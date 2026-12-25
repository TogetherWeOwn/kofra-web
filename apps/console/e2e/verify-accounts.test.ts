import { expect, test } from '@playwright/test';

test('a stale confirmation link offers a fresh link and a path to sign in', async ({ page }) => {
	const email = 'verify@example.com';
	const password = 'correct horse battery staple';
	await page.goto(`/verify?${new URLSearchParams({ email, sent: '1' })}`);
	await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Sign in to continue' })).toHaveAttribute(
		'href',
		'/sign-in'
	);

	await page.goto('/verify?token=expired');
	await page.getByRole('button', { name: 'Confirm email address' }).click();
	await expect(page.getByRole('heading', { name: 'Get a new confirmation link' })).toBeVisible();
	await expect(page.getByText('This link has expired or was already used.')).toBeVisible();
	await page.getByRole('textbox', { name: 'Email' }).fill(email);
	await page.getByRole('button', { name: 'Request a confirmation link' }).click();
	await expect(page.getByText('If this address still needs confirmation')).toBeVisible();

	const response = await page.request.get(`/__fake/last-token?${new URLSearchParams({ email })}`);
	expect(response.ok()).toBe(true);
	const { token } = (await response.json()) as { token: string };
	const link = `/verify?${new URLSearchParams({ token })}`;
	await page.goto(link);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Confirm email address' }).click();
	await expect(page).toHaveURL(/\/sign-in\?verified=1$/);

	await page.goto(link);
	await page.getByRole('button', { name: 'Confirm email address' }).click();
	await page.getByRole('link', { name: 'Sign in to continue' }).click();
	await expect(page).toHaveURL(/\/sign-in$/);
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('an invalid link can be replaced using the server-rendered form', async ({ page }) => {
		await page.goto('/verify?token=invalid');
		await page.getByRole('button', { name: 'Confirm email address' }).click();
		await expect(page.getByRole('heading', { name: 'Get a new confirmation link' })).toBeVisible();
		await page.getByRole('textbox', { name: 'Email' }).fill('example@example.com');
		await page.getByRole('button', { name: 'Request a confirmation link' }).click();
		await expect(page.getByText('If this address still needs confirmation')).toBeVisible();
	});
});
