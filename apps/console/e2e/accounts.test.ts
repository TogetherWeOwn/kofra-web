import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import smokePages from '../release-smoke-pages.json' with { type: 'json' };
import { emptyDemoBuckets } from './empty-demo';
import { typeEarly } from './type-early';

const existingPassword = 'correct horse battery staple';
const owner = 'owner@example.com';
const mfa = 'mfa@example.com';

async function axe(page: Page) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
		.analyze();
	expect(
		violations
			.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))
			.map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(' ')).join(', ')}`)
	).toEqual([]);
}

async function login(page: Page, email: string, password?: string) {
	await page.goto('/sign-in');
	await submitSignIn(page, email, password);
}

async function submitSignIn(page: Page, email: string, password = existingPassword) {
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function holdRequest(page: Page, match: (url: URL) => boolean) {
	const seen = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const pending: Promise<void>[] = [];
	const handler = (route: Route) => {
		seen.resolve();
		const done = release.promise.then(() => route.continue());
		pending.push(done);
		return done;
	};
	await page.route(match, handler);
	return {
		seen: seen.promise,
		release: async () => {
			release.resolve();
			await Promise.allSettled(pending);
			await page.unroute(match, handler);
		}
	};
}

async function typeAtEnd(locator: ReturnType<Page['getByLabel']>, text: string) {
	await locator.focus();
	await locator.press('End');
	await locator.pressSequentially(text);
}

async function saveProfileName(page: Page, value: string) {
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const name = page.getByLabel('Name', { exact: true });
	await name.fill(value);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(name).toHaveValue(value.trim());
}

async function token(page: Page, email: string) {
	const response = await page.request.get(`/__fake/last-token?${new URLSearchParams({ email })}`);
	expect(response.status()).toBe(200);
	const data = (await response.json()) as { token: string };
	return encodeURIComponent(data.token);
}

test('invite, sign-up and workspace setup lead directly to the first bucket', async ({
	page,
	baseURL
}) => {
	const signup = '/signup?invite=inv-e2e';
	await page.goto(signup);
	await axe(page);
	for (const [label, slug] of [
		['Terms of Service', 'terms'],
		['Privacy Policy', 'privacy'],
		['Data Processing Agreement', 'dpa']
	] as const) {
		await expect(page.getByRole('link', { name: label, exact: true })).toHaveAttribute(
			'href',
			`https://kofra.app/legal/${slug}`
		);
	}
	const version = page.locator('input[name="legal_version"]');
	await expect(version).toHaveValue('2026-01-01');
	const submit = async () => {
		await page.getByLabel('Name').fill('New Customer');
		await page.getByLabel('Email').fill('new@example.com');
		await page.getByLabel('Password').fill(existingPassword);
		await page.getByRole('button', { name: 'Create account' }).click();
	};
	await version.evaluate((field: HTMLInputElement) => (field.value = '2025-01-01'));
	await submit();
	await expect(page.getByText('The legal documents changed.')).toBeVisible();
	await page.goto(signup);
	await submit();
	await expect(page.getByLabel('Workspace name')).toHaveValue("New's workspace");
	await axe(page);
	const cookie = (await page.context().cookies()).find((c) => c.name === '__Host-kofra_session');
	expect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/' });
	await emptyDemoBuckets(page, baseURL!);
	await page.getByRole('button', { name: 'Create workspace' }).click();
	await expect(page).toHaveURL('/');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	for (const { path, marker } of smokePages) {
		const response = await page.request.get(path, { maxRedirects: 0 });
		expect(response.status(), path).toBe(200);
		expect(await response.text(), path).toContain(marker);
	}
	const create = page.getByRole('form', { name: 'Create your first bucket' });
	await create.getByLabel('Bucket name').fill('first-bucket');
	await create.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL('/buckets/first-bucket?created=1');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('first-bucket');
});

test('access keys guide signed-in customers to their first S3 upload', async ({ page }) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	const response = await page.goto('/keys');
	expect(response?.status()).toBe(200);
	const connection = page.getByRole('region', { name: 'Connection details' });
	await expect(connection.getByText('write access', { exact: false })).toBeVisible();
	await expect(connection.getByText('path-style addressing', { exact: false })).toBeVisible();
	await expect(connection.getByRole('link', { name: 'AWS CLI setup' })).toHaveAttribute(
		'href',
		'https://kofra.app/docs/aws-cli#profile'
	);
	await expect(connection.getByRole('link', { name: 'rclone setup' })).toHaveAttribute(
		'href',
		'https://kofra.app/docs/rclone#remote'
	);
});

/** Ends the sign-in the way another tab does, while the first page stays as it is. */
async function signOutInOtherTab(page: Page) {
	const other = await page.context().newPage();
	await other.goto('/sign-out');
	await other.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(other.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	return other;
}

async function openCreateBucket(page: Page, name: string) {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/buckets?create');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Bucket name').fill(name);
}

test('a form sent after the sign-in ended says so and leads back to its page', async ({ page }) => {
	await openCreateBucket(page, 'sent-too-late');
	await signOutInOtherTab(page);
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL('/sign-in?ended=1&next=%2Fbuckets%3Fcreate');
	await expect(page.getByText('Your last change was not saved.')).toBeVisible();
	await submitSignIn(page, owner);
	await expect(page).toHaveURL('/buckets?create');
	await expect(page.getByRole('heading', { name: 'Buckets', exact: true })).toBeVisible();
	await expect(page.getByLabel('Bucket name')).toBeVisible();
	await expect(page.getByRole('link', { name: 'sent-too-late' })).toHaveCount(0);
});

test('turning off the authenticator after the sign-in ended returns to the open confirmation', async ({
	page
}) => {
	await login(page, mfa);
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

	await page.goto('/account?disable=1');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const confirm = page.getByRole('button', { name: 'Turn off', exact: true });
	await expect(confirm).toBeVisible();

	await signOutInOtherTab(page);
	await confirm.click();
	await expect(page).toHaveURL('/sign-in?ended=1&next=%2Faccount%3Fdisable%3D1');
	await expect(page.getByText('Your last change was not saved.')).toBeVisible();

	await submitSignIn(page, mfa);
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page).toHaveURL('/account?disable=1');
	await expect(page.getByText('Turn off the authenticator app?')).toBeVisible();
	await expect(confirm).toBeVisible();
});

test('an expired two-factor sign-in returns to the requested bucket', async ({ page }) => {
	const destination = '/keys/new?bucket=backups';
	await page.goto(destination);
	await submitSignIn(page, mfa);
	const code = page.getByLabel('Code', { exact: true });
	const submit = page.getByRole('button', { name: 'Continue' });
	await code.fill('123456');
	const challenge = page.url();
	await signOutInOtherTab(page);
	await submit.click();
	await expect(page).toHaveURL('/sign-in?ended=1&next=%2Fkeys%2Fnew%3Fbucket%3Dbackups');
	await expect(page.getByText('Your last change was not saved.')).toBeVisible();
	await submitSignIn(page, mfa);
	await code.fill('123456');
	await submit.click();
	await expect(page).toHaveURL(destination);
	await expect(page.getByRole('heading', { name: 'Create access key' })).toBeVisible();

	await page.goto(challenge);
	await expect(page).toHaveURL(destination);
});

test('a plain form sent after the sign-in ended does the same', async ({ page }) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/settings/delete-workspace');
	await signOutInOtherTab(page);
	await page.locator('form input[name="confirm"]').fill('any');
	await page.locator('form button[type="submit"]').click();
	await expect(page).toHaveURL('/sign-in?ended=1&next=%2Fsettings%2Fdelete-workspace');
	await expect(page.getByText('Your last change was not saved.')).toBeVisible();
});

test('a form from before a newer sign-in changes nothing and says why', async ({ page }) => {
	await openCreateBucket(page, 'from-an-old-tab');
	const other = await signOutInOtherTab(page);
	await login(other, owner);
	await expect(other.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page.getByText('You signed in again after this page was opened')).toBeVisible();
	await expect(page.getByText('Reload the page and try again.')).toBeVisible();
	await page.reload();
	await page.getByLabel('Bucket name').fill('from-a-fresh-page');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('from-a-fresh-page');
	await page.goto('/buckets');
	await expect(page.getByRole('link', { name: 'from-an-old-tab' })).toHaveCount(0);
});

test('authenticator sign-in refuses a wrong code and accepts the fake code', async ({ page }) => {
	await page.goto('/sign-in');
	await axe(page);
	await login(page, mfa);
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await axe(page);
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Code', { exact: true }).fill('000000');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByText('That code did not work. Try again.')).toBeVisible();
	await expect(page.getByLabel('Code', { exact: true })).toBeFocused();
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('keeps an account name typed before the page is interactive, across background refreshes, then shows it as saved', async ({
	context,
	page
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	const name = page.getByLabel('Name', { exact: true });
	await typeEarly(page, '/account', 'Name', '  Typed early  ');
	await expect(name).toHaveValue('  Typed early  ');

	const otherTab = await context.newPage();
	await otherTab.goto('/account');
	await otherTab.locator('html[data-ready]').waitFor({ state: 'attached' });
	await otherTab.getByLabel('Name', { exact: true }).fill('Updated elsewhere');
	await otherTab.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(otherTab.getByText('Profile saved.')).toBeVisible();
	await otherTab.close();

	await page.getByRole('button', { name: 'Sign out all other devices' }).click();
	await expect(page.getByText('Sign-out complete.')).toBeVisible();
	await expect(name).toHaveValue('  Typed early  ');

	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(name).toHaveValue('Typed early');

	await name.fill('  Typed early  ');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(name).toHaveValue('Typed early');

	const pristineTab = await context.newPage();
	await pristineTab.goto('/account');
	await pristineTab.locator('html[data-ready]').waitFor({ state: 'attached' });
	await expect(pristineTab.getByLabel('Name', { exact: true })).toHaveValue('Typed early');

	await name.fill('  Server default  ');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(name).toHaveValue('Server default');

	await pristineTab.getByRole('button', { name: 'Sign out all other devices' }).click();
	await expect(pristineTab.getByText('Sign-out complete.')).toBeVisible();
	await expect(pristineTab.getByLabel('Name', { exact: true })).toHaveValue('Server default');
	await pristineTab.close();
});

test('keeps newer typing while an unchanged profile save is pending, including a trailing space', async ({
	page
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await saveProfileName(page, 'Alpha');

	const run = async (suffix: string) => {
		await page.goto('/account');
		await page.locator('html[data-ready]').waitFor({ state: 'attached' });
		const name = page.getByLabel('Name', { exact: true });
		const held = await holdRequest(page, (url) => url.search.startsWith('?/profile'));
		const refreshed = page.waitForResponse((res) =>
			new URL(res.url()).pathname.endsWith('/__data.json')
		);
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await held.seen;
		await typeAtEnd(name, suffix);
		await held.release();
		await refreshed;
		await expect(page.getByText('Profile saved.')).toBeVisible();
		await expect(name).toHaveValue(`Alpha${suffix}`);
	};
	await run(' Jo');
	await run(' ');
});

test('keeps newer typing while a changed profile save is pending', async ({ page }) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await saveProfileName(page, 'Alpha');

	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const name = page.getByLabel('Name', { exact: true });
	await name.fill('Gamma');
	const held = await holdRequest(page, (url) => url.search.startsWith('?/profile'));
	const refreshed = page.waitForResponse((res) =>
		new URL(res.url()).pathname.endsWith('/__data.json')
	);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await held.seen;
	await typeAtEnd(name, ' Jo');
	await held.release();
	await refreshed;
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect.poll(() => name.evaluate((el: HTMLInputElement) => el.defaultValue)).toBe('Gamma');
	await expect(name).toHaveValue('Gamma Jo');
});

test('keeps newer typing while the refresh after a profile save is loading', async ({ page }) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await saveProfileName(page, 'Alpha');

	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const name = page.getByLabel('Name', { exact: true });
	const held = await holdRequest(page, (url) => url.pathname.endsWith('/__data.json'));
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await held.seen;
	await typeAtEnd(name, ' Jo');
	await held.release();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(name).toHaveValue('Alpha Jo');
});

test('keeps token fields, allowed addresses, expiry and scopes edited while a refused save is pending', async ({
	page
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/tokens/new');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Name', { exact: true }).fill('Early token');
	await page.getByLabel('Buckets (optional)', { exact: true }).fill('photos, backups');
	await page
		.getByLabel('Allowed addresses (optional)', { exact: true })
		.fill('192.0.2.1\n198.51.100.2');
	await page.getByLabel('Expires', { exact: true }).selectOption('365');

	const held = await holdRequest(page, (url) => url.pathname === '/tokens/new');
	await page.getByRole('button', { name: 'Create token' }).click();
	await held.seen;
	await page.getByLabel('Name', { exact: true }).fill('Early token v2');
	await page.getByLabel('Buckets (optional)', { exact: true }).fill('photos, backups, more');
	await page
		.getByLabel('Allowed addresses (optional)', { exact: true })
		.fill('192.0.2.1\n198.51.100.2\n203.0.113.9');
	await page.getByLabel('Expires', { exact: true }).selectOption('1000');
	await page.getByLabel('View buckets', { exact: true }).check();
	await held.release();

	await expect(page.getByText('Choose at least one listed scope.')).toBeVisible();
	expect({
		name: await page.getByLabel('Name', { exact: true }).inputValue(),
		buckets: await page.getByLabel('Buckets (optional)', { exact: true }).inputValue(),
		addresses: await page.getByLabel('Allowed addresses (optional)', { exact: true }).inputValue(),
		expiry: await page.getByLabel('Expires', { exact: true }).inputValue(),
		scope: await page.getByLabel('View buckets', { exact: true }).isChecked()
	}).toEqual({
		name: 'Early token v2',
		buckets: 'photos, backups, more',
		addresses: '192.0.2.1\n198.51.100.2\n203.0.113.9',
		expiry: '1000',
		scope: true
	});
});

test('keeps token fields and allowed addresses typed before the page is interactive', async ({
	page
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await typeEarly(page, '/tokens/new', [
		['Name', 'Early token'],
		['Buckets (optional)', 'photos, backups'],
		['Allowed addresses (optional)', '192.0.2.1\n198.51.100.2']
	]);
	await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Early token');
	await expect(page.getByLabel('Buckets (optional)', { exact: true })).toHaveValue(
		'photos, backups'
	);
	await expect(page.getByLabel('Allowed addresses (optional)', { exact: true })).toHaveValue(
		'192.0.2.1\n198.51.100.2'
	);
	await page.getByRole('button', { name: 'Create token' }).click();
	await expect(page.getByText('Choose at least one listed scope.')).toBeVisible();
	await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Early token');
	await expect(page.getByLabel('Buckets (optional)', { exact: true })).toHaveValue(
		'photos, backups'
	);
	await expect(page.getByLabel('Allowed addresses (optional)', { exact: true })).toHaveValue(
		'192.0.2.1\n198.51.100.2'
	);
});

test('account requires CSRF and tokens can be created, rolled, and revoked', async ({
	page,
	baseURL
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible();
	await axe(page);
	const response = await page.request.post('/account?/profile', {
		form: { name: 'Changed' },
		headers: { origin: baseURL! },
		maxRedirects: 0
	});
	expect(response.status()).toBe(403);
	expect(await response.text()).toBe('This request was refused.');
	await page.goto('/tokens');
	await axe(page);
	await page.getByRole('link', { name: 'Create token' }).click();
	await page.getByLabel('Name').fill('Build scripts');
	await page.getByLabel('View buckets').check();
	await page.getByRole('button', { name: 'Create token' }).click();
	await expect(page.getByText('Copy it now. You will not see it again.')).toBeVisible();
	const first = await page.locator('#api-token').textContent();
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByText('buckets:read', { exact: true })).toBeVisible();
	await page.getByRole('link', { name: 'Roll Build scripts' }).click();
	await page.getByRole('button', { name: 'Roll token' }).dblclick();
	await expect(page.getByRole('heading', { name: 'Token Build scripts created' })).toBeVisible();
	const replacement = await page.locator('#api-token').textContent();
	expect(Boolean(first && replacement && first !== replacement)).toBe(true);
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByRole('link', { name: 'Roll Build scripts' })).toHaveCount(1);
	await page.getByRole('link', { name: 'Revoke Build scripts' }).click();
	await page.getByRole('button', { name: 'Revoke token' }).click();
	await expect(page.getByText('No API tokens yet.')).toBeVisible();
});

test('password reset works with standard form submissions', async ({
	browser,
	baseURL,
	page: accessiblePage
}) => {
	await accessiblePage.goto('/reset');
	await axe(accessiblePage);
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
	const page = await context.newPage();
	await page.goto('/reset');
	await page.getByLabel('Email').fill(owner);
	await page.getByRole('button', { name: 'Send reset link' }).click();
	await expect(
		page.getByText(
			'If an account exists for that address, we sent a link. It works for 30 minutes.'
		)
	).toBeVisible();
	await page.goto(`/reset/new?token=${await token(page, owner)}`);
	const password = 'a different test password';
	await page.getByLabel('New password').fill(password);
	await page.getByRole('button', { name: 'Set password' }).click();
	await expect(
		page.getByText('Your password was changed. Sign in with the new one.')
	).toBeVisible();
	await login(page, owner, password);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await context.close();
});

test('registers a passkey and uses it to sign in', async ({ page }) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true
		}
	});

	await login(page, 'passkeys@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.getByRole('button', { name: 'Add a passkey' }).click();
	await expect(page.getByLabel('Passkey name')).toHaveValue(/Passkey on .+ on .+/);
	await page.getByLabel('Passkey name').fill('Test device');
	await page.locator('#new-passkey-password').fill('correct horse battery staple');
	await page.getByRole('button', { name: 'Create passkey' }).click();
	await expect(
		page
			.getByRole('region', { name: 'Passkeys' })
			.getByRole('cell', { name: 'Test device' })
			.first()
	).toBeVisible();
	await expect(page.getByText('Save these recovery codes')).toBeVisible();
	const first = await page.locator('pre.code-block').first().textContent();
	await page.getByRole('button', { name: 'Set up', exact: true }).click();
	await expect(page.getByText('Scan the QR code')).toBeVisible();
	await expect(page.locator('pre.code-block').first()).toHaveText(first!);
	await page.getByRole('link', { name: 'Start over' }).click();
	await expect(page.locator('#authenticator-secret')).toHaveCount(0);
	await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toHaveCount(
		0
	);
	await expect(page.getByRole('button', { name: 'Set up', exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Create new codes' }).click();
	await expect(page.locator('pre.code-block')).toHaveCount(1);
	await expect(page.locator('pre.code-block').first()).not.toHaveText(first!);

	await page.goto('/sign-out');
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('removing the only passkey hides the revealed recovery codes', async ({ page }) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true
		}
	});

	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.getByRole('button', { name: 'Add a passkey' }).click();
	await page.getByLabel('Passkey name').fill('Temporary passkey');
	await page.locator('#new-passkey-password').fill(existingPassword);
	await page.getByRole('button', { name: 'Create passkey' }).click();
	await expect(page.locator('pre.code-block')).toBeVisible();
	await page.getByRole('link', { name: 'Remove Temporary passkey' }).click();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(page.getByText('No passkeys yet.')).toBeVisible();
	await expect(page.locator('pre.code-block')).toHaveCount(0);
});

test('a passkey-only account completes the second step with a recovery code', async ({ page }) => {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true
		}
	});
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.getByRole('button', { name: 'Add a passkey' }).click();
	await page.getByLabel('Passkey name').fill('Recovery test');
	await page.locator('#new-passkey-password').fill(existingPassword);
	await page.getByRole('button', { name: 'Create passkey' }).click();
	const codes = (await page.locator('pre.code-block').first().textContent())!.trim().split('\n');
	expect(codes).toHaveLength(10);
	await page.goto('/sign-out');
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await page.getByLabel('Recovery code').fill(codes[0]!);
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

test('an address change is confirmed without a password and the new address signs in', async ({
	page
}) => {
	await login(page, 'change@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.getByLabel('New email address').fill('changed@example.com');
	await page.getByRole('button', { name: 'Change email' }).click();
	await expect(page.getByText('We sent a link to changed@example.com')).toBeVisible();
	await page.goto(`/verify?token=${await token(page, 'changed@example.com')}`);
	await page.reload();
	await expect(page.locator('input[name="_csrf"]')).toHaveValue(/.+/);
	await page.getByRole('button', { name: 'Confirm email address' }).click();
	await expect(page.getByText('Your new email address is confirmed.')).toBeVisible();
	await page.goto('/sign-out');
	await page.getByRole('button', { name: 'Sign out', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
	await login(page, 'changed@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});
