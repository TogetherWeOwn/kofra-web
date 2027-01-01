import { expect, test, type Page, type Route } from '@playwright/test';
import { dropReads } from './drop-connection';
import { emptyDemoBuckets } from './empty-demo';
import { typeEarly } from './type-early';

async function main(page: Page) {
	return page.locator('main');
}

async function ready(page: Page) {
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
}

test.describe('first bucket on Overview', () => {
	test.use({ javaScriptEnabled: false });

	test('submits from an empty workspace, retains validation, and opens the bucket', async ({
		page,
		baseURL
	}) => {
		await emptyDemoBuckets(page, baseURL!);
		await page.goto('/');
		const form = page.getByRole('form', { name: 'Create your first bucket' });
		const name = form.getByLabel('Bucket name');
		await name.fill('Bad_Name');
		await form.getByRole('button', { name: 'Create bucket' }).click();
		await expect(name).toHaveAttribute('aria-invalid', 'true');
		await expect(name).toHaveValue('Bad_Name');
		await name.fill('first-bucket');
		await form.getByRole('button', { name: 'Create bucket' }).click();
		await expect(page).toHaveURL(/\/buckets\/first-bucket\?created=1$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('first-bucket');
		await page.goto('/');
		await expect(form).toHaveCount(0);
		await expect(page.getByRole('link', { name: 'Create bucket' })).toBeVisible();
	});

	test('opens access-key setup for the bucket just created', async ({ page }) => {
		await page.goto('/buckets?create');
		await page.getByLabel('Bucket name').fill('first-upload');
		await page.getByRole('button', { name: 'Create bucket' }).click();
		await page.getByRole('link', { name: 'access key for this bucket' }).click();
		await expect(page).toHaveURL(/\/keys\/new\?bucket=first-upload$/);
		const access = page.getByRole('combobox', { name: 'first-upload' });
		await expect(page.getByRole('combobox')).toHaveCount(1);
		await expect(access).toHaveValue('none');

		await page.getByRole('button', { name: 'Create access key' }).click();
		await expect(page.getByText('Give the key access to at least one bucket.')).toBeVisible();
		await expect(access).toHaveValue('none');
		await page.getByRole('link', { name: 'Choose from all buckets' }).click();
		await expect(page.getByRole('combobox', { name: 'projects' })).toBeVisible();

		await page.goto('/keys/new?bucket=unknown-bucket');
		await expect(page.getByRole('combobox', { name: 'projects' })).toHaveValue('none');
		await expect(page.getByRole('combobox', { name: 'unknown-bucket' })).toHaveCount(0);

		await page.goto('/keys/new?bucket=first-upload');
		await page.getByLabel('Name (optional)').fill('first-upload-key');
		await access.selectOption('read_write');
		await page.getByRole('button', { name: 'Create access key' }).click();
		await expect(page.getByText('Copy the secret now')).toBeVisible();
		await page.goto('/keys');
		await expect(page.getByRole('row', { name: /first-upload-key/ })).toContainText(
			'Read and write: first-upload'
		);
	});
});

test('keeps a bucket name typed before the page is interactive', async ({ page }) => {
	await typeEarly(page, '/buckets?create', 'Bucket name', 'my-photos');
	await expect(page.getByLabel('Bucket name')).toHaveValue('my-photos');
});

test('create a bucket, refuse a wrong confirmation, then delete it', async ({ page }) => {
	await page.goto('/buckets');
	await page.getByRole('link', { name: 'Create bucket' }).first().click();
	await expect(page).toHaveURL(/\/buckets\?create$/);
	await page.getByLabel('Bucket name').fill('Bad_Name');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page.getByText('is not a valid bucket name')).toBeVisible();
	await expect(page.getByLabel('Bucket name')).toHaveAttribute('aria-invalid', 'true');
	await page.getByLabel('Bucket name').fill('e2e-bucket');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL(/\/buckets\/e2e-bucket\?created=1$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('e2e-bucket');
	await page.goto('/buckets');
	await expect(
		(await main(page)).getByRole('link', { name: 'e2e-bucket', exact: true })
	).toBeVisible();

	await page.getByRole('link', { name: 'Delete bucket e2e-bucket' }).click();
	await expect(page.getByText('Deletes the empty bucket "e2e-bucket"')).toBeVisible();
	await page.getByLabel('Type e2e-bucket to confirm').fill('e2e-bucke');
	await page.getByRole('button', { name: 'Delete bucket' }).click();
	await expect(page.getByText('The name you typed does not match.')).toBeVisible();
	await page.goto('/buckets');
	await expect(
		(await main(page)).getByRole('link', { name: 'e2e-bucket', exact: true })
	).toBeVisible();

	await page.goto('/buckets/e2e-bucket/delete');
	await ready(page);
	await page.getByLabel('Type e2e-bucket to confirm').fill('e2e-bucket');
	const posts: string[] = [];
	const clickedTwice = Promise.withResolvers<void>();
	await page.route('**/buckets/e2e-bucket/delete', async (route) => {
		posts.push(route.request().method());
		await clickedTwice.promise;
		await route.continue();
	});
	const confirm = page.getByRole('button', { name: 'Delete bucket' });
	await confirm.click({ noWaitAfter: true });
	await expect.poll(() => posts.length).toBe(1);
	await page.mouse.down();
	await page.mouse.up();
	clickedTwice.resolve();
	await expect(page).toHaveURL(/\/buckets\?deleted=e2e-bucket$/);
	expect(posts).toEqual(['POST']);
	await expect(page.getByText('The bucket e2e-bucket is gone.')).toBeVisible();
	await expect(
		(await main(page)).getByRole('link', { name: 'e2e-bucket', exact: true })
	).toHaveCount(0);
});

test('a bucket name that is too long is refused, not cut short', async ({ page }) => {
	const long = 'photos-and-documents-of-the-lisbon-office-archived-at-the-end-of-2026';
	await page.goto('/buckets?create');
	await ready(page);
	await page.getByLabel('Bucket name').pressSequentially(long);
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page.getByLabel('Bucket name')).toHaveAttribute('aria-invalid', 'true');
	await expect(page.getByLabel('Bucket name')).toHaveValue(long);
	await page.goto('/buckets');
	await expect(page.getByRole('link', { name: /^photos-and-documents/ })).toHaveCount(0);
});

test('a bucket may be named like a page, such as "new"', async ({ page }) => {
	await page.goto('/buckets?create');
	await ready(page);
	await page.getByLabel('Bucket name').fill('new');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL(/\/buckets\/new\?created=1$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('new');
});

test('two batches picked during an upload are both kept', async ({ page }) => {
	await page.goto('/buckets/projects');
	await ready(page);
	const input = page.locator('input[type="file"]');
	const big = Buffer.alloc(3_000_000, 1);
	await input.setInputFiles({
		name: 'first.bin',
		mimeType: 'application/octet-stream',
		buffer: big
	});
	await input.setInputFiles({
		name: 'second.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('two')
	});
	await expect(page.getByText('Uploaded, 3 B')).toBeVisible();
	await expect(page.getByText('Uploaded, 3 MB')).toBeVisible();
	await page.reload();
	await expect(page.getByRole('rowheader', { name: 'first.bin' })).toBeVisible();
	await expect(page.getByRole('rowheader', { name: 'second.txt' })).toBeVisible();
});

test('leaving the bucket page while an upload is starting sends no file', async ({ page }) => {
	await page.goto('/buckets/projects');
	await ready(page);
	const puts: string[] = [];
	page.on('request', (r) => {
		if (r.method() === 'PUT') puts.push(r.url());
	});
	const presign = Promise.withResolvers<Route>();
	await page.route('**/buckets/projects/upload', presign.resolve);
	await page.locator('input[type="file"]').setInputFiles({
		name: 'left-behind.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('never sent')
	});
	const route = await presign.promise;
	await page
		.getByRole('navigation', { name: 'Console sections' })
		.getByRole('link', { name: 'Usage' })
		.click();
	await expect(page).toHaveURL(/\/usage$/);
	await route.continue();
	const response = await route.request().response();
	expect(await response?.json()).toMatchObject({ method: 'PUT' });
	await page.goBack();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('projects');
	expect(puts).toEqual([]);
	await expect(page.getByRole('rowheader', { name: 'left-behind.txt' })).toHaveCount(0);
});

test.describe('confirming the deletion of a bucket', () => {
	const bucket = 'typed-only';
	const copy = async (page: Page, text: string) => {
		const source = page.getByRole('textbox', { name: 'copy source' });
		await page.evaluate(() => {
			const input = document.createElement('input');
			input.setAttribute('aria-label', 'copy source');
			document.body.insertBefore(input, document.body.firstChild);
		});
		await source.fill(text);
		await source.press('ControlOrMeta+a');
		await source.press('ControlOrMeta+c');
	};

	test.beforeEach(async ({ page }) => {
		await page.goto('/buckets?create');
		await page.getByLabel('Bucket name').fill(bucket);
		await page.getByRole('button', { name: 'Create bucket' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(bucket);
	});

	test('takes the name from the keyboard, not from the clipboard or a drag', async ({ page }) => {
		await page.goto(`/buckets/${bucket}/delete`);
		await ready(page);
		await copy(page, bucket);
		const source = page.getByRole('textbox', { name: 'copy source' });
		await source.press('End');
		await source.press('ControlOrMeta+v');
		await expect(source).toHaveValue(bucket + bucket);
		const field = page.getByLabel(`Type ${bucket} to confirm`);
		const refused = page.getByText('Type the name by hand. It cannot be pasted here.');

		await field.press('ControlOrMeta+v');
		await expect(refused).toBeVisible();
		await expect(field).toHaveValue('');
		await field.press('t');
		await expect(refused).toHaveCount(0);

		await source.press('ControlOrMeta+a');
		await source.dragTo(field);
		await expect(refused).toBeVisible();
		await expect(field).toHaveValue('t');

		await field.press('End');
		await field.pressSequentially(bucket.slice(1));
		await page.getByRole('button', { name: 'Delete bucket' }).click();
		await expect(page).toHaveURL(new RegExp(`/buckets\\?deleted=${bucket}$`));
	});

	test('stays locked while the page cannot refuse a paste', async ({ page, browser, baseURL }) => {
		const context = await browser.newContext({
			baseURL,
			javaScriptEnabled: false,
			storageState: await page.context().storageState()
		});
		const plain = await context.newPage();
		await plain.goto(`/buckets/${bucket}/delete`);
		await expect(plain.getByLabel(`Type ${bucket} to confirm`)).toBeDisabled();
		// Chrome shows no <noscript> text when only the test turned scripts off.
		expect(await plain.content()).toContain('Enable JavaScript to delete a bucket.');
		await plain.getByRole('button', { name: 'Delete bucket' }).click();
		await expect(plain.getByText('The name you typed does not match.')).toBeVisible();
		await context.close();
		await page.goto(`/buckets/${bucket}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(bucket);
	});
});

test('a bucket that holds files cannot be deleted', async ({ page }) => {
	await page.goto('/buckets/backups/delete');
	await expect(page.getByText('This bucket still holds files')).toBeVisible();
	await expect(page.getByText('Delete every file in the bucket first')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete bucket' })).toHaveCount(0);
});

test('create an access key: the secret is shown once, then revoke it with confirmation', async ({
	page
}) => {
	await page.goto('/keys/new');
	await ready(page);
	await page.getByRole('button', { name: 'Create access key' }).click();
	await expect(page.getByText('Give the key access to at least one bucket.')).toBeVisible();
	await page.getByLabel('Name (optional)').fill('e2e-key');
	await page.getByLabel('projects').selectOption('read');
	await page.getByRole('button', { name: 'Create access key' }).click();
	await expect(page.getByText('Copy the secret now')).toBeVisible();
	const secret = await page.locator('#key-secret').innerText();
	expect(secret).toMatch(/^[A-Za-z0-9]{40}$/);
	const id = await page.locator('#key-id').innerText();
	await expect(page.getByText(`AWS_SECRET_ACCESS_KEY=${secret}`)).toBeVisible();

	await page.goto('/keys');
	await expect(page.getByRole('row', { name: /e2e-key/ })).toContainText('Read only: projects');
	expect(await page.content()).not.toContain(secret);

	await page.getByRole('link', { name: 'Revoke key e2e-key' }).click();
	await expect(page.getByText(`Revokes access key ${id}`)).toBeVisible();
	await page.getByRole('button', { name: 'Revoke key' }).click();
	await expect(page).toHaveURL(new RegExp(`/keys/${id}/revoke$`));
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Revoke key' }).click();
	await expect(page).toHaveURL(new RegExp(`/keys\\?revoked=${id}$`));
	await expect(page.getByRole('row', { name: /e2e-key/ })).toHaveCount(0);
});

test('a lost connection does not take away the secret of a new access key', async ({ page }) => {
	await page.goto('/keys/new');
	await ready(page);
	await page.getByLabel('projects').selectOption('read');
	await dropReads(page);
	await page.getByRole('button', { name: 'Create access key' }).click();
	await expect(page.locator('#key-secret')).toHaveText(/^[A-Za-z0-9]{40}$/);
});

for (const { list, fill, create, reveal } of [
	{
		list: '/keys',
		fill: (page: Page) => page.getByLabel('projects').selectOption('read'),
		create: 'Create access key',
		reveal: '#key-secret'
	},
	{
		list: '/tokens',
		fill: (page: Page) => page.getByLabel('View buckets').check(),
		create: 'Create token',
		reveal: '#api-token'
	}
])
	test(`what was just created is in ${list}, also when the list was loaded ahead on hover`, async ({
		page
	}) => {
		await page.goto(`${list}/new`);
		await ready(page);
		await page.locator('#name').fill('loaded-ahead');
		await fill(page);
		const ahead = page.waitForResponse(`**${list}/__data.json*`);
		await page.getByRole('link', { name: 'Cancel' }).hover();
		await (await ahead).finished();
		await page.getByRole('button', { name: create }).click();
		await expect(page.locator(reveal)).toHaveText(/.+/);
		await page.getByRole('link', { name: 'Done' }).click();
		await expect(page).toHaveURL(new RegExp(`${list}$`));
		await expect(page.getByRole('row', { name: /loaded-ahead/ })).toHaveCount(1);
	});

test('the server refuses destructive actions without confirmation', async ({ page, request }) => {
	await page.goto('/keys');
	const origin = new URL(page.url()).origin;
	const res = await request.post('/keys/KF7Q2M8X4T7R5N0B/revoke', {
		form: {},
		headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	expect(((await res.json()) as { type: string; status: number }).status).toBe(400);
	const bucket = await request.post('/buckets/backups/delete', {
		form: { confirm: 'wrong' },
		headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	expect(((await bucket.json()) as { status: number }).status).toBe(400);
	const workspace = await request.post('/settings/delete-workspace', {
		form: { confirm: 'ws_wrong' },
		headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	expect(((await workspace.json()) as { status: number }).status).toBe(400);
	const reset = await request.post('/settings/reset-demo', {
		form: {},
		headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	expect(((await reset.json()) as { status: number }).status).toBe(400);
	const cross = await request.post('/keys/KF7Q2M8X4T7R5N0B/revoke', {
		form: { confirm: 'yes' },
		headers: { origin: 'https://evil.example' }
	});
	expect(cross.status()).toBe(403);
	await page.goto('/keys');
	await expect(page.getByRole('row', { name: /nightly-backup/ })).toBeVisible();
	await page.goto('/settings');
	await expect(page.getByText('Workspace deletion requested')).toHaveCount(0);
});

test('a refused form moves focus to the field at fault', async ({ page }) => {
	await page.goto('/keys/new');
	await ready(page);
	await page.getByRole('button', { name: 'Create access key' }).click();
	await expect(page.getByText('Give the key access to at least one bucket.')).toBeVisible();
	await expect(page.locator('select').first()).toBeFocused();
});

test('the phone menu takes focus and gives it back on Escape', async ({ browser }) => {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await page.goto('/');
	await ready(page);
	const button = page.getByRole('button', { name: 'Menu' });
	await button.click();
	await expect(
		page.getByRole('navigation', { name: 'Console sections' }).getByRole('link').first()
	).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(button).toBeFocused();
	await expect(page.getByRole('navigation', { name: 'Console sections' })).toBeHidden();
	await context.close();
});

test('upload a file, see it listed, and download it through a presigned link', async ({ page }) => {
	await page.goto('/buckets/projects');
	await ready(page);
	await page.locator('input[type="file"]').setInputFiles({
		name: 'e2e note.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('hello from the e2e test\n')
	});
	await expect(page.getByText('Uploaded, 24 B')).toBeVisible();
	await expect(page.getByRole('rowheader', { name: 'e2e note.txt' })).toBeVisible();
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download e2e note.txt' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toBe('e2e_note.txt.demo.txt');
});

test('folders open, and the breadcrumb leads back', async ({ page }) => {
	await page.goto('/buckets/backups');
	await page.getByRole('link', { name: 'server/' }).click();
	await page.getByRole('link', { name: 'db/' }).click();
	await expect(page).toHaveURL(/prefix=server%2Fdb%2F$/);
	await expect(page.getByRole('rowheader', { name: '2026-11-19.sql.gz' })).toBeVisible();
	await page
		.getByRole('navigation', { name: 'Breadcrumb' })
		.getByRole('link', { name: 'server' })
		.click();
	await expect(page.getByRole('link', { name: 'db/' })).toBeVisible();
});

test('request and cancel workspace deletion', async ({ page }) => {
	await page.goto('/settings/delete-workspace');
	await expect(page.getByText('Requests deletion of this workspace')).toBeVisible();
	const id = await page.locator('label[for="confirm"] code').innerText();
	await page.getByLabel(/Type the workspace ID/).fill(id);
	await page.getByRole('button', { name: 'Request deletion' }).click();
	await expect(page).toHaveURL(/done=deletion-requested$/);
	await expect(page.getByText('Workspace deletion requested')).toBeVisible();
	await page.getByRole('button', { name: 'Cancel deletion' }).first().click();
	await expect(page).toHaveURL(/done=deletion-cancelled$/);
	await expect(page.getByText('Workspace deletion requested')).toHaveCount(0);
});

test('reset the demo after a change', async ({ page }) => {
	await page.goto('/buckets?create');
	await ready(page);
	await page.getByLabel('Bucket name').fill('to-be-reset');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL(/to-be-reset/);
	await page.goto('/settings/reset-demo');
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: 'Reset demo data' }).click();
	await expect(page).toHaveURL(/done=demo-reset$/);
	await page.goto('/buckets');
	await expect(page.getByRole('link', { name: 'to-be-reset', exact: true })).toHaveCount(0);
});

test('billing stays off without a test key: buttons are disabled and say why', async ({ page }) => {
	await page.goto('/billing');
	await expect(page.getByText('Billing is not connected yet').first()).toBeVisible();
	await expect(page.getByRole('button', { name: 'Choose this plan' })).toBeDisabled();
	await expect(page.getByRole('button', { name: 'Manage payment details' })).toBeDisabled();
});

test('charts read out by keyboard and offer a table', async ({ page }) => {
	await page.goto('/usage');
	await ready(page);
	const slider = page.getByRole('slider', { name: 'Downloads per day: day' });
	await slider.focus();
	const last = await slider.getAttribute('aria-valuetext');
	await page.keyboard.press('ArrowLeft');
	const before = await slider.getAttribute('aria-valuetext');
	expect(before).not.toBe(last);
	await page.keyboard.press('Home');
	await expect(slider).toHaveAttribute('aria-valuenow', '0');
	await page.getByText('Table view').first().click();
	await expect(page.getByRole('table').first().getByRole('row')).toHaveCount(31);
});

test('the phone menu opens and closes', async ({ browser }) => {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	const page = await context.newPage();
	await page.goto('/');
	await ready(page);
	const nav = page.getByRole('navigation', { name: 'Console sections' });
	await expect(nav).toBeHidden();
	await page.getByRole('button', { name: 'Menu' }).click();
	await expect(nav).toBeVisible();
	await nav.getByRole('link', { name: 'Usage' }).click();
	await expect(page).toHaveURL(/\/usage$/);
	await expect(nav).toBeHidden();
	await context.close();
});

test('toggles added by client navigation show the current theme', async ({ browser }) => {
	const context = await browser.newContext({ colorScheme: 'dark' });
	const page = await context.newPage();
	await page.goto('/');
	await ready(page);
	await page
		.getByRole('navigation', { name: 'Console sections' })
		.getByRole('link', { name: 'Settings' })
		.click();
	await expect(page).toHaveURL(/\/settings$/);
	const toggles = page.getByRole('button', { name: 'Dark theme' });
	await expect(toggles).toHaveCount(2);
	for (const t of await toggles.all()) await expect(t).toHaveAttribute('aria-pressed', 'true');
	await context.close();
});

test('the theme toggle switches and is announced as pressed', async ({ browser }) => {
	const context = await browser.newContext({ colorScheme: 'light' });
	const page = await context.newPage();
	await page.goto('/settings');
	await ready(page);
	const toggle = page.getByRole('button', { name: 'Dark theme' }).first();
	await toggle.click();
	await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await context.close();
});
