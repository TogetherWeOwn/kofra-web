import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import smokePages from '../release-smoke-pages.json' with { type: 'json' };
import { dropDataReads, dropReads } from './drop-connection';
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

test('keeps an account name typed before the page is interactive, then shows it as saved', async ({
	page
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	const name = page.getByLabel('Name', { exact: true });
	await typeEarly(page, '/account', 'Name', '  Typed early  ');
	await expect(name).toHaveValue('  Typed early  ');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(name).toHaveValue('Typed early');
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

test('roll token sends one request on quick double submit and allows retry after failure', async ({
	page
}) => {
	await login(page, owner);
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/tokens');
	await page.getByRole('link', { name: 'Create token' }).click();
	await page.getByLabel('Name').fill('Roll retry check');
	await page.getByLabel('View buckets').check();
	await page.getByRole('button', { name: 'Create token' }).click();
	const first = await page.locator('#api-token').textContent();
	expect(first).toBeTruthy();
	await page.getByRole('link', { name: 'Done' }).click();
	await page.getByRole('link', { name: 'Roll Roll retry check' }).click();
	await expect(page.getByRole('heading', { name: 'Roll Roll retry check?' })).toBeVisible();

	const posts: string[] = [];
	const firstHeld = Promise.withResolvers<void>();
	const retryHeld = Promise.withResolvers<void>();
	await page.route('**/tokens/new?roll=*', async (route) => {
		if (route.request().method() !== 'POST') {
			await route.continue();
			return;
		}
		posts.push(route.request().method());
		if (posts.length === 1) {
			await firstHeld.promise;
			await route.fulfill({
				status: 429,
				contentType: 'application/json',
				body: JSON.stringify({
					type: 'failure',
					status: 429,
					data: JSON.stringify([
						{ problem: 1 },
						{ message: 2, hint: 3, requestId: 4 },
						'Too many requests.',
						'Wait a moment, then try again.',
						'req_fake_roll_retry'
					])
				})
			});
			return;
		}
		if (posts.length === 2) {
			await retryHeld.promise;
		}
		await route.continue();
	});

	const submit = page.getByRole('button', { name: 'Roll token' });
	await submit.click({ noWaitAfter: true });
	await expect.poll(() => posts.length).toBe(1);
	await expect(submit).toHaveAttribute('aria-disabled', 'true');
	await page.mouse.down();
	await page.mouse.up();
	firstHeld.resolve();
	await expect(page.getByText('Too many requests.')).toBeVisible();
	await expect(page.getByText('req_fake_roll_retry')).toBeVisible();
	await expect(submit).not.toHaveAttribute('aria-disabled', 'true');
	expect(posts).toEqual(['POST']);

	await submit.click({ noWaitAfter: true });
	await expect.poll(() => posts.length).toBe(2);
	await expect(submit).toHaveAttribute('aria-disabled', 'true');
	await page.mouse.down();
	await page.mouse.up();
	retryHeld.resolve();
	await expect(page.getByRole('heading', { name: 'Token Roll retry check created' })).toBeVisible();
	expect(posts).toEqual(['POST', 'POST']);
	const replacement = await page.locator('#api-token').textContent();
	expect(Boolean(first && replacement && first !== replacement)).toBe(true);
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByRole('link', { name: 'Roll Roll retry check' })).toHaveCount(1);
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

test('a lost connection does not take away a new API token', async ({ page }) => {
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/tokens/new');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Name').fill('Connection check');
	await page.getByLabel('View buckets').check();
	await dropReads(page);
	await page.getByRole('button', { name: 'Create token' }).click();
	await expect(page.locator('#api-token')).toHaveText(/.+/);
});

/** A click on a link starts its read one frame and one task later. */
const afterClick = (page: Page) =>
	page.evaluate(
		() =>
			new Promise((done) =>
				requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))
			)
	);

const accountPaths = new Set(['/account', '/account/__data.json']);

function trackAccountGets(page: Page) {
	const seen: string[] = [];
	const onRequest = (req: Request) => {
		const pathname = new URL(req.url()).pathname;
		if (req.method() === 'GET' && accountPaths.has(pathname)) seen.push(pathname);
	};
	page.on('request', onRequest);
	return { seen, stop: () => page.off('request', onRequest) };
}

test('a lost connection does not take away the codes of a new authenticator app', async ({
	page
}) => {
	const twoStep = page.getByRole('region', { name: 'Two-step verification' });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await twoStep.getByRole('button', { name: 'Set up' }).click();
	await page.locator('#totp-code').fill('123456');
	await page.locator('#totp-password').fill(existingPassword);
	const reconnect = await dropDataReads(page);
	const reads = trackAccountGets(page);
	await twoStep.getByRole('button', { name: 'Confirm setup' }).click();
	await expect(twoStep.locator('pre.code-block')).toBeVisible();
	await expect(twoStep.getByText('On', { exact: true })).toBeVisible();
	await expect(recovery.getByText('10 left')).toBeVisible();
	await expect(recovery.getByRole('button', { name: 'Create new codes' })).toBeVisible();
	expect(reads.seen).toEqual([]);
	reads.stop();
	await reconnect();

	await page.goto(`/confirm-identity?${new URLSearchParams({ next: '/account?disable=1' })}`);
	await page.getByLabel('Password').fill(existingPassword);
	await page.getByLabel('Code').fill('123456');
	await page.getByRole('button', { name: 'Confirm' }).click();
	await twoStep.getByRole('button', { name: 'Turn off' }).click();
	await expect(twoStep.getByText('Off', { exact: true })).toBeVisible();
});

test('the account page is read again once the codes of a new authenticator app are gone', async ({
	page
}) => {
	const twoStep = page.getByRole('region', { name: 'Two-step verification' });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const turnedOn = page.getByText('Two-step verification turned on');
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const before = await turnedOn.count();
	await twoStep.getByRole('button', { name: 'Set up' }).click();
	await twoStep.getByRole('link', { name: 'Start over' }).click();
	await twoStep.getByRole('button', { name: 'Set up' }).click();
	await page.locator('#totp-code').fill('123456');
	await page.locator('#totp-password').fill(existingPassword);
	await twoStep.getByRole('button', { name: 'Confirm setup' }).click();
	await expect(twoStep.locator('pre.code-block')).toBeVisible();
	const { promise: held, resolve: release } = Promise.withResolvers<void>();
	await page.route('**/account/__data.json*', async (route) => {
		await held;
		await route.continue();
	});
	const read = page.waitForRequest('**/account/__data.json*');
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	await read;
	await expect(twoStep.locator('pre.code-block')).toHaveCount(0);
	await expect(twoStep.getByText('On', { exact: true })).toBeVisible();
	await expect(recovery.getByText('10 left')).toBeVisible();
	await expect(turnedOn).toHaveCount(before);
	release();
	await expect(turnedOn).toHaveCount(before + 1);
	await expect(recovery.getByText('10 left')).toBeVisible();

	await page.goto(`/confirm-identity?${new URLSearchParams({ next: '/account?disable=1' })}`);
	await page.getByLabel('Password').fill(existingPassword);
	await page.getByLabel('Code').fill('123456');
	await page.getByRole('button', { name: 'Confirm' }).click();
	await twoStep.getByRole('button', { name: 'Turn off' }).click();
	await expect(twoStep.getByText('Off', { exact: true })).toBeVisible();
});

test('a lost connection does not take away the codes of a first passkey', async ({ page }) => {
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
	const passkeys = page.getByRole('region', { name: 'Passkeys' });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.getByRole('button', { name: 'Add a passkey' }).click();
	await page.getByLabel('Passkey name').fill('Connection check');
	await page.locator('#new-passkey-password').fill(existingPassword);
	const reconnect = await dropDataReads(page);
	const reads = trackAccountGets(page);
	await page.getByRole('button', { name: 'Create passkey' }).click();
	await expect(passkeys.locator('pre.code-block')).toBeVisible();
	const cell = passkeys.getByRole('cell', { name: 'Connection check', exact: true });
	await expect(cell).toBeVisible();
	await expect(recovery.getByText('10 left')).toBeVisible();
	await expect(recovery.getByRole('button', { name: 'Create new codes' })).toBeVisible();
	const codes = await passkeys.locator('pre.code-block').textContent();
	expect(codes!.trim().split('\n')).toHaveLength(10);
	await page.getByRole('link', { name: 'Account', exact: true }).dblclick();
	await afterClick(page);
	expect(reads.seen).toEqual([]);
	await expect(passkeys.locator('pre.code-block')).toHaveText(codes!);
	reads.stop();
	await reconnect();

	await page.getByRole('link', { name: 'Overview', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	await expect(cell).toBeVisible();
	await expect(passkeys.locator('pre.code-block')).toHaveCount(0);
	const again = page.waitForResponse('**/account/__data.json*');
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	expect((await again).ok()).toBe(true);
	await page.getByRole('link', { name: 'Remove Connection check' }).click();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(page.getByText('No passkeys yet.')).toBeVisible();
});

/** Shows the ten codes of a first passkey. */
async function firstPasskeyCodes(page: Page, names: string[], whileSaving?: () => Promise<void>) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	const passkeys = page.getByRole('region', { name: 'Passkeys' });
	const codes = page.locator('pre.code-block');
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	for (const [index, name] of names.entries()) {
		const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
			options: {
				protocol: 'ctap2',
				transport: 'internal',
				hasResidentKey: true,
				hasUserVerification: true,
				isUserVerified: true
			}
		});
		await page.getByRole('button', { name: 'Add a passkey' }).click();
		await page.getByLabel('Passkey name').fill(name);
		if (index === 0) await page.locator('#new-passkey-password').fill(existingPassword);
		const { promise: held, resolve: answer } = Promise.withResolvers<void>();
		const finish = '**/account/passkey/finish';
		await page.route(finish, async (route) => {
			await held;
			await route.continue();
		});
		const saving = page.waitForRequest(finish);
		await page.getByRole('button', { name: 'Create passkey' }).click();
		await saving;
		await whileSaving?.();
		answer();
		await expect(passkeys.getByRole('cell', { name, exact: true })).toBeVisible();
		await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
	}
	const text = (await codes.textContent())!;
	expect(text.trim().split('\n')).toHaveLength(10);
	return {
		passkeys,
		codes,
		/** Drops every read of page data from here on. */
		async disconnect() {
			const reconnect = await dropDataReads(page);
			const reads = trackAccountGets(page);
			return {
				reconnect,
				/**
				 * The same ten codes are there, and nothing has tried to read the page. A link under the
				 * mouse is loaded ahead: that read may fail, because it never replaces the page.
				 */
				async kept({ hovered = false } = {}) {
					await expect(codes).toHaveText(text);
					if (!hovered) expect(reads.seen).toEqual([]);
				}
			};
		}
	};
}

async function removeOnlyPasskey(page: Page, name: string) {
	await page.getByRole('link', { name: `Remove ${name}` }).click();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(page.getByText('No passkeys yet.')).toBeVisible();
}

test('a lost connection does not take away recovery codes when a passkey is removed', async ({
	page
}) => {
	const { passkeys, codes, disconnect } = await firstPasskeyCodes(page, ['Keep', 'Discard']);
	const { reconnect, kept } = await disconnect();
	const question = passkeys.getByText('Remove Discard?');
	await page.getByRole('link', { name: 'Remove Discard' }).click();
	await expect(question).toBeVisible();
	await kept({ hovered: true });
	await passkeys.getByRole('link', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await page.goBack();
	await expect(question).toBeVisible();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(passkeys.getByRole('cell', { name: 'Discard', exact: true })).toHaveCount(0);
	await expect(passkeys.getByRole('cell', { name: 'Keep', exact: true })).toBeVisible();
	await expect(question).toHaveCount(0);
	await kept({ hovered: true });
	await reconnect();

	// If the answer is lost, the last passkey may be gone and the codes with it.
	const posts = '**/account?/removePasskey*';
	await page.route(posts, (route) => route.abort('connectionreset'));
	await page.getByRole('link', { name: 'Remove Keep' }).click();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(passkeys.getByText('That did not work')).toBeVisible();
	await expect(codes).toHaveCount(0);
	await page.unroute(posts);
	await removeOnlyPasskey(page, 'Keep');
	await expect(
		page.getByRole('region', { name: 'Recovery codes' }).getByText('0 left')
	).toBeVisible();
});

test('a lost connection does not take away recovery codes when a passkey is renamed', async ({
	page
}) => {
	const { passkeys, codes, disconnect } = await firstPasskeyCodes(page, ['Old name']);
	const { reconnect, kept } = await disconnect();
	const renamed = passkeys.getByRole('cell', { name: 'New name', exact: true });
	await page.getByRole('button', { name: 'Rename Old name' }).click();
	await passkeys.getByLabel('Passkey name').fill('New name');
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(passkeys.getByText('Passkey renamed.')).toBeVisible();
	await expect(renamed).toBeVisible();
	await expect(page.getByRole('button', { name: 'Save name' })).toHaveCount(0);
	await kept();
	await reconnect();

	await page.getByRole('link', { name: 'Overview', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	await expect(renamed).toBeVisible();
	await expect(codes).toHaveCount(0);
	await removeOnlyPasskey(page, 'New name');
});

test('a lost connection does not take away recovery codes when the authenticator setup starts over', async ({
	page
}) => {
	const { codes, disconnect } = await firstPasskeyCodes(page, ['Start over check']);
	const twoStep = page.getByRole('region', { name: 'Two-step verification' });
	const setUp = twoStep.getByRole('button', { name: 'Set up' });
	await setUp.click();
	await expect(page.locator('#authenticator-secret')).toBeVisible();
	const { reconnect, kept } = await disconnect();
	await twoStep.getByRole('link', { name: 'Start over' }).click();
	await expect(setUp).toBeVisible();
	await expect(page.locator('#authenticator-secret')).toHaveCount(0);
	await kept();
	await reconnect();

	// Replacement codes go with a click on Account, and only then is the page read again.
	const old = (await codes.textContent())!;
	await page.getByRole('button', { name: 'Create new codes' }).click();
	await expect(codes).toHaveCount(1);
	await expect(codes).not.toHaveText(old);
	const read = page.waitForResponse('**/account/__data.json*');
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	expect((await read).ok()).toBe(true);
	await expect(codes).toHaveCount(0);
	await removeOnlyPasskey(page, 'Start over check');
});

test('recovery codes stay on screen when Account is clicked just before they arrive', async ({
	page
}) => {
	const account = page.getByRole('link', { name: 'Account', exact: true });
	const { codes, disconnect } = await firstPasskeyCodes(page, ['Early click'], async () => {
		await account.click();
		await afterClick(page);
	});
	const { reconnect, kept } = await disconnect();
	await kept();

	// The answer to this request is lost, so the codes on screen may no longer be the valid ones.
	const posts = '**/account?/recovery';
	await page.route(posts, (route) => route.abort('connectionreset'));
	await reconnect();
	const read = page.waitForResponse('**/account/__data.json*');
	await page.getByRole('button', { name: 'Create new codes' }).click();
	await expect(codes).toHaveCount(0);
	await expect(page.getByText('That did not work')).toBeVisible();
	expect((await read).ok()).toBe(true);
	await page.unroute(posts);
	await removeOnlyPasskey(page, 'Early click');
});

test('a refused form does not read the page while recovery codes are on screen', async ({
	page
}) => {
	const { disconnect } = await firstPasskeyCodes(page, ['Kept', 'Removed elsewhere']);
	const { reconnect, kept } = await disconnect();
	const password = page.getByRole('region', { name: 'Password', exact: true });
	await password.getByLabel('Current password').fill('not the right password');
	await password.getByLabel('New password').fill('temporary horse battery staple');
	await password.getByRole('button', { name: 'Change' }).click();
	await expect(password.getByText('That email and password do not match.')).toBeVisible();
	await kept();

	// One passkey is removed in another tab, so its new name is refused.
	const other = await page.context().newPage();
	await other.goto('/account');
	await other.getByRole('link', { name: 'Remove Removed elsewhere' }).click();
	await other.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(other.getByRole('cell', { name: 'Removed elsewhere', exact: true })).toHaveCount(0);
	await other.close();
	await page.getByRole('button', { name: 'Rename Removed elsewhere' }).click();
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(page.getByText('That item is no longer available.')).toBeVisible();
	await kept();
	await reconnect();
	await page.reload();
	await removeOnlyPasskey(page, 'Kept');
});

test('a refused form says why while recovery codes are on screen and the address has a query', async ({
	page
}) => {
	const { passkeys, codes } = await firstPasskeyCodes(page, ['Query check']);
	const text = (await codes.textContent())!;
	await page.getByRole('link', { name: 'Remove Query check' }).click();
	await expect(passkeys.getByText('Remove Query check?')).toBeVisible();
	await expect(page).toHaveURL(/\?removePasskey=/);
	const email = page.getByRole('region', { name: 'Email', exact: true });
	await email.getByLabel('New email address').fill('a@b');
	await email.getByRole('button', { name: 'Change email' }).click();
	await expect(email.getByText('Enter a valid email address.')).toBeVisible();
	await expect(codes).toHaveText(text);
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(page.getByText('No passkeys yet.')).toBeVisible();
});

test('a password change in another tab refuses new recovery codes without losing the reveal', async ({
	page
}) => {
	await login(page, mfa);
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const createCodes = recovery.getByRole('button', { name: 'Create new codes' });
	await createCodes.click();
	const codes = recovery.locator('pre.code-block');
	await expect(codes).toBeVisible();
	const original = (await codes.textContent())!;

	const other = await page.context().newPage();
	const temporary = 'temporary horse battery staple';
	async function changePassword(current: string, next: string) {
		await other.goto('/account');
		await other.locator('html[data-ready]').waitFor({ state: 'attached' });
		const password = other.getByRole('region', { name: 'Password', exact: true });
		const currentPassword = password.getByLabel('Current password');
		if (await currentPassword.count()) await currentPassword.fill(current);
		await password.getByLabel('New password').fill(next);
		await password.getByRole('button', { name: 'Change' }).click();
		await expect(password.getByText('Password changed.')).toBeVisible();
	}
	await changePassword(existingPassword, temporary);

	const reads = trackAccountGets(page);
	const refused = page.waitForResponse('**/account?/recovery');
	try {
		await createCodes.click();
		expect((await refused).status()).toBe(403);
		await expect(recovery.getByText('so nothing was changed.', { exact: false })).toBeVisible();
		await expect(recovery.getByText('Reload the page and try again.')).toBeVisible();
		await expect(codes).toHaveText(original);
		expect(reads.seen).toEqual([]);
	} finally {
		reads.stop();
		await changePassword(temporary, existingPassword);
	}
});

test('removing the last passkey clears codes even when another tab removed the first', async ({
	page
}) => {
	const { codes, passkeys } = await firstPasskeyCodes(page, ['First', 'Last']);
	const other = await page.context().newPage();
	await other.goto('/account');
	await other.getByRole('link', { name: 'Remove First' }).click();
	await other.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(other.getByRole('cell', { name: 'First', exact: true })).toHaveCount(0);

	await expect(passkeys.getByRole('cell', { name: 'First', exact: true })).toBeVisible();
	await expect(codes).toBeVisible();
	await page.getByRole('link', { name: 'Remove Last' }).click();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(codes).toHaveCount(0);
	await expect(passkeys.getByText('No passkeys yet.')).toBeVisible();
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	await expect(recovery.getByText('0 left')).toBeVisible();
	await expect(recovery.getByRole('button', { name: 'Create new codes' })).toHaveCount(0);
});

test('turning off the authenticator keeps revealed codes when another tab added a passkey', async ({
	page
}) => {
	await login(page, 'recovery@example.com');
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	const twoStep = page.getByRole('region', { name: 'Two-step verification' });
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await twoStep.getByRole('button', { name: 'Set up' }).click();
	await page.locator('#totp-code').fill('123456');
	await page.locator('#totp-password').fill(existingPassword);
	await twoStep.getByRole('button', { name: 'Confirm setup' }).click();
	await expect(twoStep.locator('pre.code-block')).toBeVisible();

	await page.goto(`/confirm-identity?${new URLSearchParams({ next: '/account?disable=1' })}`);
	await page.getByLabel('Password').fill(existingPassword);
	await page.getByLabel('Code').fill('123456');
	await page.getByRole('button', { name: 'Confirm' }).click();
	await expect(page).toHaveURL('/account?disable=1');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const createCodes = recovery.getByRole('button', { name: 'Create new codes' });
	const codes = recovery.locator('pre.code-block');
	await createCodes.click();
	await expect(codes).toBeVisible();
	const original = (await codes.textContent())!;

	const other = await page.context().newPage();
	const cdp = await other.context().newCDPSession(other);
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
	await other.goto('/account');
	await other.getByRole('button', { name: 'Add a passkey' }).click();
	await other.getByLabel('Passkey name').fill('Added in another tab');
	await other.getByRole('button', { name: 'Create passkey' }).click();
	await expect(
		other.getByRole('cell', { name: 'Added in another tab', exact: true })
	).toBeVisible();

	await expect(page.getByText('No passkeys yet.')).toBeVisible();
	const reads = trackAccountGets(page);
	try {
		await twoStep.getByRole('button', { name: 'Turn off' }).click();
		await expect(twoStep.getByText('Off', { exact: true })).toBeVisible();
		await expect(codes).toHaveText(original);
		await expect(recovery.getByText('10 left')).toBeVisible();
		await expect(createCodes).toBeVisible();
		expect(reads.seen).toEqual([]);
	} finally {
		reads.stop();
		await other.reload();
		await removeOnlyPasskey(other, 'Added in another tab');
	}
});

test('a delayed Create new codes answer cannot reveal codes revoked by the last passkey removal', async ({
	page
}) => {
	await firstPasskeyCodes(page, ['Last authenticator']);
	await page.reload();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const createCodes = recovery.getByRole('button', { name: 'Create new codes' });
	const codes = page.locator('pre.code-block');
	await expect(codes).toHaveCount(0);
	const button = await createCodes.elementHandle();
	const held = Promise.withResolvers<void>();
	const made = Promise.withResolvers<number>();
	const posts = '**/account?/recovery';
	await page.route(posts, async (route) => {
		const response = await route.fetch({ maxRedirects: 0 });
		made.resolve(response.status());
		await held.promise;
		await route.fulfill({ response });
	});
	const delivered = page.waitForResponse(posts);
	try {
		await createCodes.click();
		expect(await made.promise).toBe(200);
		await removeOnlyPasskey(page, 'Last authenticator');
		await expect(recovery.getByText('0 left')).toBeVisible();
	} finally {
		held.resolve();
	}
	expect((await delivered).ok()).toBe(true);
	// The button was detached by the removal. Its busy marker still tracks the reply callback.
	await page.waitForFunction((node) => !node.hasAttribute('aria-disabled'), button);
	await expect(codes).toHaveCount(0);
	await expect(recovery.getByText('0 left')).toBeVisible();
	await expect(createCodes).toHaveCount(0);
});

async function holdAccountAnswer(page: Page, posts: string) {
	const ready = Promise.withResolvers<number>();
	const release = Promise.withResolvers<void>();
	await page.route(posts, async (route) => {
		const response = await route.fetch({ maxRedirects: 0 });
		ready.resolve(response.status());
		await release.promise;
		await route.fulfill({ response });
	});
	return { status: ready.promise, release: release.resolve };
}

test('removing a passkey without a factor snapshot clears codes and discards a pending reveal', async ({
	page
}) => {
	const { codes, passkeys } = await firstPasskeyCodes(page, ['Removed elsewhere', 'Last']);
	const other = await page.context().newPage();
	await other.goto('/account');
	await other.getByRole('link', { name: 'Remove Removed elsewhere' }).click();
	await other.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(other.getByRole('cell', { name: 'Removed elsewhere' })).toHaveCount(0);

	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const createCodes = recovery.getByRole('button', { name: 'Create new codes' });
	// Track the pending callback even if the form is removed from the page.
	const button = await createCodes.elementHandle();
	const pending = await holdAccountAnswer(page, '**/account?/recovery');
	try {
		await createCodes.click();
		expect(await pending.status).toBe(200);

		// The delete succeeded, but the Account action could not return a factor snapshot.
		await page.route('**/account?/removePasskey*', async (route) => {
			const response = await route.fetch({ maxRedirects: 0 });
			expect((await response.json()).type).toBe('success');
			await route.fulfill({
				response,
				json: { type: 'redirect', status: 303, location: '/account#passkeys' }
			});
		});
		await page.getByRole('link', { name: 'Remove Last' }).click();
		await page.getByRole('button', { name: 'Remove passkey' }).click();
		await expect(passkeys.getByRole('cell', { name: 'Last', exact: true })).toHaveCount(0);
		await expect(codes).toHaveCount(0);
		await expect(createCodes).toHaveCount(0);
	} finally {
		pending.release();
	}
	await page.waitForFunction((node) => !node.hasAttribute('aria-disabled'), button);
	await expect(passkeys.getByText('No passkeys yet.')).toBeVisible();
	await expect(codes).toHaveCount(0);
});

test('a late factor snapshot cannot re-enable recovery after the last passkey removal', async ({
	page
}) => {
	const { codes } = await firstPasskeyCodes(page, ['Last authenticator']);
	const twoStep = page.getByRole('region', { name: 'Two-step verification' });
	await twoStep.getByRole('button', { name: 'Set up' }).click();
	await page.locator('#totp-code').fill('123456');
	await twoStep.getByRole('button', { name: 'Confirm setup' }).click();
	const turnOff = twoStep.getByRole('link', { name: 'Turn off', exact: true });
	await expect(turnOff).toBeVisible();

	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const createCodes = recovery.getByRole('button', { name: 'Create new codes' });
	const pending = await holdAccountAnswer(page, '**/account?/recovery');
	const older = await holdAccountAnswer(page, '**/account?/totpDisable*');
	try {
		await createCodes.click();
		expect(await pending.status).toBe(200);
		await turnOff.click();
		const confirm = twoStep.getByRole('button', { name: 'Turn off', exact: true });
		const button = await confirm.elementHandle();
		await confirm.click();
		expect(await older.status).toBe(200);

		await removeOnlyPasskey(page, 'Last authenticator');
		await expect(createCodes).toHaveCount(0);

		older.release();
		await page.waitForFunction((node) => !node.hasAttribute('aria-disabled'), button);
		await expect(createCodes).toHaveCount(0);
		await expect(codes).toHaveCount(0);
	} finally {
		older.release();
		pending.release();
	}
});

test('a lost answer to removing one of two passkeys takes the recovery codes away', async ({
	page
}) => {
	const { passkeys, codes } = await firstPasskeyCodes(page, ['First', 'Second']);
	const posts = '**/account?/removePasskey*';
	// The passkey is removed, but the page never hears of it.
	await page.route(posts, async (route) => {
		await route.fetch({ maxRedirects: 0 });
		await route.abort('connectionreset');
	});
	await page.getByRole('link', { name: 'Remove First' }).click();
	await page.getByRole('button', { name: 'Remove passkey' }).click();
	await expect(codes).toHaveCount(0);
	await expect(passkeys.getByRole('cell', { name: 'First', exact: true })).toHaveCount(0);
	await page.unroute(posts);
	await removeOnlyPasskey(page, 'Second');
});

test('forms still work after a password change while new recovery codes are on their way', async ({
	page
}) => {
	await login(page, mfa);
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const { promise: held, resolve: answer } = Promise.withResolvers<void>();
	const { promise: made, resolve: done } = Promise.withResolvers<void>();
	await page.route('**/account?/recovery', async (route) => {
		const response = await route.fetch();
		done();
		await held;
		await route.fulfill({ response });
	});
	await page.getByRole('button', { name: 'Create new codes' }).click();
	await made;
	const password = page.getByRole('region', { name: 'Password', exact: true });
	const current = password.getByLabel('Current password');
	if (await current.count()) await current.fill(existingPassword);
	await password.getByLabel('New password').fill(existingPassword);
	await password.getByRole('button', { name: 'Change' }).click();
	await expect(password.getByText('Password changed.')).toBeVisible();
	answer();
	await expect(page.locator('pre.code-block')).toBeVisible();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(page.locator('pre.code-block')).toBeVisible();
});

test('a refused password change hides the earlier password changed notice while codes are on screen', async ({
	page
}) => {
	const password = page.getByRole('region', { name: 'Password', exact: true });
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	await login(page, mfa);
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });

	const current = password.getByLabel('Current password');
	if (await current.count()) await current.fill(existingPassword);
	await password.getByLabel('New password').fill(existingPassword);
	await password.getByRole('button', { name: 'Change' }).click();
	await expect(page).toHaveURL('/account?password=changed');
	await expect(password.getByText('Password changed.')).toBeVisible();

	await recovery.getByRole('button', { name: 'Create new codes' }).click();
	const codes = recovery.locator('pre.code-block');
	await expect(codes).toBeVisible();
	const text = (await codes.textContent())!;
	expect(text.trim().split('\n')).toHaveLength(10);

	if (await current.count()) await current.fill(existingPassword);
	await password.getByLabel('New password').fill('password123456');
	await password.getByRole('button', { name: 'Change' }).click();
	await expect(
		password.getByText('Choose a password that has not appeared in a data breach.')
	).toBeVisible();
	await expect(password.getByText('Password changed.')).toHaveCount(0);
	await expect(codes).toHaveText(text);

	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(password.getByText('Password changed.')).toHaveCount(0);
	await expect(codes).toHaveText(text);
});

test('a read of Account that began before recovery codes arrived does not take them away when it fails', async ({
	page
}) => {
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const codes = recovery.locator('pre.code-block');
	await login(page, mfa);
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });

	const dataUrl = '**/account/__data.json*';
	let navReads = 0;
	const navStarted = Promise.withResolvers<void>();
	const failNav = Promise.withResolvers<void>();
	await page.route(dataUrl, async (route) => {
		navReads += 1;
		if (navReads === 1) {
			navStarted.resolve();
			await failNav.promise;
		}
		await route.abort('connectionreset');
	});
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	await navStarted.promise;
	await recovery.getByRole('button', { name: 'Create new codes' }).click();
	await expect(codes).toBeVisible();
	const navCodes = (await codes.textContent())!;
	expect(navCodes.trim().split('\n')).toHaveLength(10);
	failNav.resolve();
	await afterClick(page);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await expect(page.getByText('Something went wrong')).toHaveCount(0);
	await expect(codes).toHaveText(navCodes);
	expect(navReads).toBe(1);
	await page.unroute(dataUrl);

	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	let saveReads = 0;
	const saveStarted = Promise.withResolvers<void>();
	const failSave = Promise.withResolvers<void>();
	await page.route(dataUrl, async (route) => {
		saveReads += 1;
		if (saveReads === 1) {
			saveStarted.resolve();
			await failSave.promise;
		}
		await route.abort('connectionreset');
	});
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await saveStarted.promise;
	await recovery.getByRole('button', { name: 'Create new codes' }).click();
	await expect(codes).toBeVisible();
	const saveCodes = (await codes.textContent())!;
	expect(saveCodes.trim().split('\n')).toHaveLength(10);
	failSave.resolve();
	await afterClick(page);
	await expect(page.getByText('Something went wrong')).toHaveCount(0);
	await expect(codes).toHaveText(saveCodes);
	expect(saveReads).toBe(1);
	await page.unroute(dataUrl);
});

async function changePassword(page: Page) {
	const password = page.getByRole('region', { name: 'Password', exact: true });
	const current = password.getByLabel('Current password');
	if (await current.count()) await current.fill(existingPassword);
	await password.getByLabel('New password').fill(existingPassword);
	await password.getByRole('button', { name: 'Change' }).click();
	await expect(password.getByText('Password changed.')).toBeVisible();
}

test('Account forms still work after closing an open question with the sidebar link', async ({
	page
}) => {
	await login(page, mfa);
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });

	const menu = page.getByRole('button', { name: 'Menu' });
	async function openAccount() {
		if (await menu.isVisible()) await menu.click();
		await page.getByRole('link', { name: 'Account', exact: true }).click();
	}
	await openAccount();
	const twoStep = page.getByRole('region', { name: 'Two-step verification' });
	await twoStep.getByRole('link', { name: 'Turn off', exact: true }).click();
	const question = twoStep.getByText('Turn off the authenticator app?', { exact: false });
	await expect(question).toBeVisible();

	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const createCodes = recovery.getByRole('button', { name: 'Create new codes' });
	const codes = recovery.locator('pre.code-block');
	await createCodes.click();
	await expect(codes).toBeVisible();
	await changePassword(page);
	await expect(codes).toBeVisible();
	await expect(question).toBeVisible();

	await openAccount();
	await expect(page).toHaveURL('/account');
	await expect(question).toHaveCount(0);
	await expect(codes).toHaveCount(0);

	await page.getByLabel('Name', { exact: true }).fill('Updated profile');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByText('Profile saved.')).toBeVisible();
	await createCodes.click();
	await expect(codes).toBeVisible();
});

test('external links work and internal links refresh after a password change under recovery codes', async ({
	page
}) => {
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	const codes = recovery.locator('pre.code-block');
	const errors: string[] = [];
	page.on('pageerror', (err) => errors.push(err.message));

	await login(page, mfa);
	await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

	for (const name of ['Documentation', 'Licences']) {
		await page.goto('/account');
		await page.locator('html[data-ready]').waitFor({ state: 'attached' });
		await recovery.getByRole('button', { name: 'Create new codes' }).click();
		await expect(codes).toBeVisible();
		await changePassword(page);
		const link = page.getByRole('link', { name });
		const href = (await link.getAttribute('href'))!;
		await page.route(href, (route) =>
			route.fulfill({ status: 200, contentType: 'text/html', body: `<h1>${name}</h1>` })
		);
		await link.click();
		await expect(page).toHaveURL(href);
		await expect(page.getByRole('heading', { name })).toBeVisible();
		await page.unroute(href);
	}
	expect(errors).toEqual([]);

	await page.goto('/account');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	const tokensLink = page.getByRole('link', { name: 'API tokens', exact: true });
	await tokensLink.hover();
	await tokensLink.dispatchEvent('mousedown');
	await recovery.getByRole('button', { name: 'Create new codes' }).click();
	await expect(codes).toBeVisible();
	await changePassword(page);
	const fresh = page.waitForResponse('**/tokens/__data.json*');
	await tokensLink.click();
	expect((await fresh).ok()).toBe(true);
	await expect(page).toHaveURL('/tokens');
	expect(errors).toEqual([]);
});

test('Back after changing the password with recovery codes visible leaves Overview forms usable', async ({
	page,
	baseURL
}) => {
	await emptyDemoBuckets(page, baseURL!);
	await login(page, mfa);
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	const create = page.getByRole('form', { name: 'Create your first bucket' });
	await expect(create).toBeVisible();
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByRole('link', { name: 'Account', exact: true }).click();
	const recovery = page.getByRole('region', { name: 'Recovery codes' });
	await recovery.getByRole('button', { name: 'Create new codes' }).click();
	const codes = recovery.locator('pre.code-block');
	await expect(codes).toBeVisible();

	// Press without following the link, which used to preload the old session for Back.
	await page.getByRole('link', { name: 'Overview', exact: true }).dispatchEvent('mousedown');
	await changePassword(page);
	await expect(codes).toBeVisible();

	await page.goBack();
	await expect(page).toHaveURL('/');
	await create.getByLabel('Bucket name').fill('after-back');
	await create.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL('/buckets/after-back?created=1');
});

test('a password change without script still works while recovery codes are on screen', async ({
	browser,
	baseURL
}) => {
	const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
	const page = await context.newPage();
	await login(page, mfa);
	await page.getByLabel('Code', { exact: true }).fill('123456');
	await page.getByRole('button', { name: 'Continue' }).click();
	await page.goto('/account');
	await page.getByRole('button', { name: 'Create new codes' }).click();
	await expect(page.locator('pre.code-block')).toBeVisible();
	const password = page.getByRole('region', { name: 'Password', exact: true });
	const current = password.getByLabel('Current password');
	if (await current.count()) await current.fill(existingPassword);
	await password.getByLabel('New password').fill(existingPassword);
	await password.getByRole('button', { name: 'Change' }).click();
	await expect(page.getByText('Password changed.')).toBeVisible();
	await context.close();
});

test('recovery codes stay on screen when the password changes or a form cannot be sent', async ({
	page
}) => {
	const { passkeys, disconnect } = await firstPasskeyCodes(page, ['Other forms']);
	const { reconnect, kept } = await disconnect();
	const password = page.getByRole('region', { name: 'Password', exact: true });
	const temporary = 'temporary horse battery staple';
	// The second change works only if the page knows the session that the first one began.
	for (const [current, next] of [
		[existingPassword, temporary],
		[temporary, existingPassword]
	]) {
		await password.getByLabel('Current password').fill(current!);
		await password.getByLabel('New password').fill(next!);
		const answer = page.waitForResponse((res) => res.request().method() === 'POST');
		await password.getByRole('button', { name: 'Change' }).click();
		expect(await (await answer).json()).toMatchObject({ type: 'success' });
		await expect(password.getByText('Password changed.')).toBeVisible();
		await kept();
	}

	const posts = '**/account?/renamePasskey';
	await page.route(posts, (route) => route.abort('connectionreset'));
	await page.getByRole('button', { name: 'Rename Other forms' }).click();
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(passkeys.getByText('That did not work')).toBeVisible();
	await kept();
	await page.unroute(posts);
	await reconnect();
	await removeOnlyPasskey(page, 'Other forms');
});

for (const { open, state } of [
	{ open: false, state: '' },
	{ open: true, state: ' while the question to turn off the app is open' }
])
	test(`a lost connection does not take away replacement recovery codes${state}`, async ({
		page
	}) => {
		const recovery = page.getByRole('region', { name: 'Recovery codes' });
		await login(page, mfa);
		await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
		await page.locator('html[data-ready]').waitFor({ state: 'attached' });
		await page.getByLabel('Code', { exact: true }).fill('123456');
		await page.getByRole('button', { name: 'Continue' }).click();
		await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
		await page.goto('/account');
		await page.locator('html[data-ready]').waitFor({ state: 'attached' });
		if (open) {
			await page.getByRole('link', { name: 'Turn off' }).click();
			await expect(page.getByRole('button', { name: 'Turn off' })).toBeVisible();
		}
		const reconnect = await dropDataReads(page);
		const reads = trackAccountGets(page);
		await recovery.getByRole('button', { name: 'Create new codes' }).click();
		await expect(recovery.locator('pre.code-block')).toBeVisible();
		await expect(recovery.getByText('10 left')).toBeVisible();
		const text = (await recovery.locator('pre.code-block').textContent())!;
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByText('Profile saved.')).toBeVisible();
		await expect(recovery.locator('pre.code-block')).toHaveText(text);
		expect(reads.seen).toEqual([]);
		reads.stop();
		await reconnect();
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

for (const colorScheme of ['light', 'dark'] as const) {
	test(`recent security activity is keyboard-scrollable only when it overflows (${colorScheme})`, async ({
		page
	}) => {
		await page.emulateMedia({ colorScheme });
		await page.setViewportSize({ width: 390, height: 844 });
		await login(page, 'security-log@example.com');
		await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
		await page.goto('/account');
		const activity = page.getByRole('region', { name: 'Recent security activity' });
		await expect(activity.getByRole('table')).toHaveAccessibleName('Recent security activity');
		const scroller = activity.locator('.table-wrap');
		await expect(scroller).toHaveAttribute('tabindex', '0');
		const scrollableViolations = async () =>
			(
				await new AxeBuilder({ page })
					.include('section[aria-labelledby="security"]')
					.withRules(['scrollable-region-focusable'])
					.analyze()
			).violations;
		expect(await scrollableViolations()).toEqual([]);

		for (let keypress = 0; keypress < 40; keypress++) {
			await page.keyboard.press('Tab');
			if (await scroller.evaluate((element) => element === document.activeElement)) break;
		}
		await expect(scroller).toBeFocused();
		await expect(scroller).toHaveCSS('outline-style', 'solid');
		await expect(scroller).not.toHaveCSS('outline-width', '0px');
		const scrollLeft = () => scroller.evaluate((element) => element.scrollLeft);
		const checkScrolling = async () => {
			await page.keyboard.press('ArrowRight');
			await expect.poll(scrollLeft).toBeGreaterThan(0);
			await page.keyboard.press('ArrowLeft');
			await expect.poll(scrollLeft).toBe(0);
		};
		await checkScrolling();

		const resize = async (width: 390 | 1440, target: Locator) => {
			await page.setViewportSize({ width, height: 844 });
			await expect(scroller).toHaveAttribute('tabindex', width === 390 ? '0' : '-1');
			await expect(target).toBeFocused();
		};
		const roundTrip = async (target: Locator) => {
			await resize(1440, target);
			await resize(390, target);
		};
		await roundTrip(scroller);
		await checkScrolling();
		await roundTrip(scroller);
		await checkScrolling();

		await resize(1440, scroller);
		expect(await scrollableViolations()).toEqual([]);
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		await expect(scroller).not.toBeFocused();

		const name = page.getByRole('textbox', { name: 'Name', exact: true });
		await name.focus();
		await resize(390, name);
		await roundTrip(name);
		await roundTrip(name);
	});
}
