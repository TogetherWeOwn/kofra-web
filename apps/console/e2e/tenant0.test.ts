import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page, type Route } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { rcloneFirstUpload } from '../src/lib/snippets.js';
import { FAKE as STORAGE } from './fake-storage.js';
import { THEMES, VIEWPORTS } from './pages';

const FAKE = 'http://127.0.0.1:4178';
const DEPLOYED = 'http://127.0.0.1:4179';

test.beforeEach(async ({ request }) => {
	expect((await request.post(`${FAKE}/__test/reset`)).status()).toBe(204);
});

async function ready(page: Page) {
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
}
const main = (page: Page) => page.locator('main');

test('as deployed, nothing is served without an Access token, and storage is never called', async ({
	request
}) => {
	const before = (await (await request.get(`${FAKE}/__test/calls`)).json()) as string[];
	for (const path of [
		'/',
		'/buckets',
		'/buckets/files',
		'/keys',
		'/usage',
		'/settings',
		'/sign-in'
	]) {
		const res = await request.get(`${DEPLOYED}${path}`, { maxRedirects: 0 });
		expect(res.status(), path).toBe(403);
	}
	const forged = await request.get(`${DEPLOYED}/buckets`, {
		headers: {
			'cf-access-jwt-assertion': [{ alg: 'RS256', kid: 'k1' }, {}, 'sig']
				.map((p) =>
					Buffer.from(typeof p === 'string' ? p : JSON.stringify(p)).toString('base64url')
				)
				.join('.')
		}
	});
	expect(forged.status()).toBe(403);
	const upload = await request.post(`${DEPLOYED}/buckets/files/upload`, {
		data: { key: 'x.txt', size: 1 },
		headers: { origin: DEPLOYED }
	});
	expect(upload.status()).toBe(403);
	const del = await request.post(`${DEPLOYED}/buckets/scratch/delete`, {
		form: { confirm: 'scratch' },
		headers: { origin: DEPLOYED }
	});
	expect(del.status()).toBe(403);
	const after = (await (await request.get(`${FAKE}/__test/calls`)).json()) as string[];
	expect(after.length).toBe(before.length);
});

test('sign-in shows the static notice in tenant0 mode', async ({ page }) => {
	await page.goto('/sign-in');
	await expect(
		page.getByText('This console opens your own workspace.', { exact: false })
	).toBeVisible();
	await expect(page.getByText('sample data', { exact: false })).toHaveCount(0);
	await expect(page.getByRole('link', { name: 'Open your workspace' })).toBeVisible();
	await expect(page.locator('input[type="password"]')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toHaveCount(0);
});

test('buckets: the console lists what it can open, protects files, and offers the rest', async ({
	page
}) => {
	await page.goto('/buckets');
	const m = main(page);
	await expect(m.getByRole('link', { name: 'files', exact: true })).toBeVisible();
	await expect(m.getByRole('link', { name: 'scratch', exact: true })).toBeVisible();
	await expect(m.getByRole('link', { name: 'Delete bucket files' })).toHaveCount(0);
	await expect(m.getByRole('row', { name: /files.*Protected/ })).toBeVisible();
	await expect(m.getByRole('heading', { name: 'Not open in the console' })).toBeVisible();
	await expect(m.getByRole('link', { name: 'Open nntune in the console' })).toBeVisible();
	await expect(page.getByText('Live data')).toBeVisible();
	await expect(page.getByText('Owner workspace').first()).toBeVisible();
	await expect(page.getByRole('link', { name: 'Billing' })).toHaveCount(0);
});

test('the files bucket cannot be deleted, not even by a crafted request', async ({
	page,
	request
}) => {
	await page.goto('/buckets/files/delete');
	await expect(page.getByText('This bucket is protected')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete bucket' })).toHaveCount(0);
	const res = await request.post('/buckets/files/delete', {
		form: { confirm: 'files' },
		headers: { origin: 'http://127.0.0.1:4177' }
	});
	expect(await res.text()).toContain('protected');
	await page.goto('/buckets');
	await expect(main(page).getByRole('link', { name: 'files', exact: true })).toBeVisible();
	const calls = (await (await request.get(`${FAKE}/__test/calls`)).json()) as string[];
	expect(calls.filter((c) => c === 'DELETE /files')).toEqual([]);
});

test('create a bucket, then delete it with the typed confirmation', async ({ page }) => {
	await page.goto('/buckets?create');
	await ready(page);
	await page.getByLabel('Bucket name').fill('e2e-new');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL(/\/buckets\/e2e-new\?created=1$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('e2e-new');
	await page.goto('/buckets/e2e-new/delete');
	await page.getByLabel('Type e2e-new to confirm').fill('e2e-new');
	await page.getByRole('button', { name: 'Delete bucket' }).click();
	await expect(page).toHaveURL(/\/buckets\?deleted=e2e-new$/);
	await expect(main(page).getByRole('link', { name: 'e2e-new', exact: true })).toHaveCount(0);
});

test('browse folders and pages of files', async ({ page }) => {
	await page.goto('/buckets/files');
	const m = main(page);
	for (const f of ['docs/', 'many/', 'photos/'])
		await expect(m.getByRole('link', { name: f })).toBeVisible();
	await expect(m.getByRole('rowheader', { name: 'notes.txt' })).toBeVisible();
	await m.getByRole('link', { name: 'docs/' }).click();
	await expect(m.getByRole('link', { name: 'plans/' })).toBeVisible();
	await expect(m.getByRole('rowheader', { name: 'readme.txt' })).toBeVisible();
	await page.goto('/buckets/files?prefix=many/');
	await expect(m.getByRole('rowheader', { name: /^file-\d+\.txt$/ })).toHaveCount(200);
	await m.getByRole('link', { name: 'Next page' }).click();
	await expect(m.getByRole('rowheader', { name: /^file-\d+\.txt$/ })).toHaveCount(30);
	await expect(m.getByRole('rowheader', { name: 'file-229.txt' })).toBeVisible();
	await m.getByRole('link', { name: 'First page' }).click();
	await expect(m.getByRole('rowheader', { name: 'file-000.txt' })).toBeVisible();
});

test('download through a short-lived presigned link', async ({ page, request }) => {
	await page.goto('/buckets/files?prefix=docs/');
	const href = await page.getByRole('link', { name: 'Download readme.txt' }).getAttribute('href');
	const res = await request.get(href!, { maxRedirects: 0 });
	expect(res.status()).toBe(303);
	const target = res.headers()['location']!;
	expect(target).toMatch(
		/^http:\/\/127\.0\.0\.1:4178\/files\/docs\/readme\.txt\?X-Amz-Algorithm=AWS4-HMAC-SHA256&/
	);
	expect(target).toContain('X-Amz-Expires=300');
	const file = await request.get(target);
	expect(file.status()).toBe(200);
	expect(await file.text()).toBe('Read me first.\n');
	expect(
		(
			await request.get(
				target.replace(/X-Amz-Signature=[0-9a-f]+/, `X-Amz-Signature=${'0'.repeat(64)}`)
			)
		).status()
	).toBe(403);
});

test('unconfirmed uploads keep their original bucket links after navigation and retry', async ({
	page
}) => {
	// Give both fake buckets the file details capability, like a live workspace.
	await page.route(/\/buckets\/(files|scratch)\/__data\.json/, async (route) => {
		const response = await route.fetch();
		const data = await response.json();
		const props = data.nodes.at(-1).data[0];
		props.canOpen = props.canWrite;
		await route.fulfill({ response, json: data });
	});
	await page.goto('/buckets');
	await ready(page);
	// A direct client-side navigation keeps the same uploader mounted.
	async function openBucket(bucket: string) {
		await page.evaluate((name) => {
			const link = document.createElement('a');
			link.href = `/buckets/${name}`;
			document.body.appendChild(link);
			link.click();
			link.remove();
		}, bucket);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(bucket);
	}
	const first = Promise.withResolvers<Route>();
	const unconfirmed = { status: 409, json: { code: 'replaced' } };
	await page.route('**/buckets/*/upload/object?*', (route) => route.fulfill(unconfirmed));
	await page.route('**/buckets/scratch/upload/object?*', first.resolve, { times: 1 });
	const choose = () =>
		page.locator('input[type="file"]').setInputFiles({
			name: 'a b.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('test')
		});
	await openBucket('scratch');
	await choose();
	const pending = await first.promise;
	await openBucket('files');
	await choose();
	await pending.fulfill(unconfirmed);
	const links = page.getByRole('link', { name: 'Open the file in a new tab' });
	async function checkLinks() {
		await expect(links).toHaveCount(2);
		await expect(links.first()).toHaveAttribute('href', '/buckets/scratch/file?key=a%20b.txt');
		await expect(links.last()).toHaveAttribute('href', '/buckets/files/file?key=a%20b.txt');
	}
	await checkLinks();
	const retry = page.waitForResponse('**/buckets/scratch/upload/object?*');
	await page.getByRole('button', { name: 'Retry a b.txt' }).first().click();
	await retry;
	await checkLinks();
});

test('upload a small and a multipart file; an existing name is never replaced', async ({
	page,
	request
}) => {
	await page.goto('/buckets/scratch');
	await ready(page);
	const input = page.locator('input[type="file"]');
	await input.setInputFiles({
		name: 'hello.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('hello there')
	});
	await expect(page.getByText('Uploaded, 11 B')).toBeVisible();
	const big = Buffer.alloc(16 * 1024 * 1024 + 10, 7);
	await input.setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: big });
	await expect(page.getByText(/Uploaded, 16(\.\d)? MB/)).toBeVisible({ timeout: 60_000 });
	await page.reload();
	await expect(main(page).getByRole('rowheader', { name: 'hello.txt' })).toBeVisible();
	await expect(main(page).getByRole('rowheader', { name: 'big.bin' })).toBeVisible();
	const href = await page.getByRole('link', { name: 'Download big.bin' }).getAttribute('href');
	const loc = (await request.get(href!, { maxRedirects: 0 })).headers()['location']!;
	expect((await (await request.get(loc)).body()).length).toBe(big.length);
	await ready(page);
	await page.locator('input[type="file"]').setInputFiles({
		name: 'hello.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('replacement')
	});
	await expect(
		page.getByText('Failed: "hello.txt" already exists. Give your file a different name')
	).toBeVisible();
	await expect(page.getByRole('button', { name: /^Retry/ })).toHaveCount(0);
	const bytesOf = async (name: string) => {
		const link = await request.get(href!.replace('big.bin', name), { maxRedirects: 0 });
		return (await request.get(link.headers()['location']!)).text();
	};
	expect(await bytesOf('hello.txt')).toBe('hello there');
	const area = page.getByRole('group', { name: 'Upload area' });
	await expect(area).toContainText('If a name is taken, choose a different name');
	await expect(area).not.toContainText(/delete/i);
	await page.locator('input[type="file"]').setInputFiles({
		name: 'hello-2.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('replacement')
	});
	await expect(page.getByText('Uploaded, 11 B')).toBeVisible();
	expect(await bytesOf('hello-2.txt')).toBe('replacement');
	expect(await bytesOf('hello.txt')).toBe('hello there');
});

test('leaving the page during a multipart upload stops it on storage', async ({
	page,
	request
}) => {
	await page.goto('/buckets/scratch');
	await ready(page);
	const partPath = '/buckets/scratch/upload/part';
	const release = Promise.withResolvers<void>();
	await page.route(
		(url) => url.pathname === partPath,
		async (route) => {
			await release.promise;
			await route.abort().catch(() => {});
		}
	);
	const part = page.waitForRequest(
		(req) => req.method() === 'PUT' && new URL(req.url()).pathname === partPath
	);
	const open = async () =>
		((await (await request.get(`${FAKE}/__test/uploads`)).json()) as { open: number }).open;
	try {
		await page.locator('input[type="file"]').setInputFiles({
			name: 'leave.bin',
			mimeType: 'application/octet-stream',
			buffer: Buffer.alloc(48 * 1024 * 1024, 3)
		});
		await part;
		await expect.poll(open).toBe(1);
		await page.goto('/keys');
		await expect.poll(open).toBe(0);
	} finally {
		release.resolve();
	}
	await page.goto('/buckets/scratch');
	await expect(main(page).getByRole('rowheader', { name: 'leave.bin' })).toHaveCount(0);
});

const secondPart = (url: URL) =>
	url.pathname === '/buckets/scratch/upload/part' && url.searchParams.get('n') === '2';

test('a multipart upload whose part is refused is stopped on storage', async ({
	page,
	request
}) => {
	await page.goto('/buckets/scratch');
	await ready(page);
	await page.route(secondPart, (route) => route.fulfill({ status: 400 }));
	const failed = page.waitForResponse((res) => secondPart(new URL(res.url())));
	const open = async () =>
		((await (await request.get(`${FAKE}/__test/uploads`)).json()) as { open: number }).open;
	await page.locator('input[type="file"]').setInputFiles({
		name: 'broken.bin',
		mimeType: 'application/octet-stream',
		buffer: Buffer.alloc(48 * 1024 * 1024, 4)
	});
	await failed;
	await expect.poll(open).toBe(0);
});

test('an upload that lost its connection goes on from the stored parts on Retry', async ({
	page
}) => {
	// The automatic retries alone wait 12 seconds.
	test.setTimeout(60_000);
	await page.goto('/buckets/scratch');
	await ready(page);
	const stored: string[] = [];
	page.on('response', (res) => {
		const url = new URL(res.url());
		if (url.pathname.endsWith('/upload/part') && res.ok()) stored.push(url.searchParams.get('n')!);
	});
	await page.route(secondPart, (route) => route.abort());
	const buffer = Buffer.alloc(40 * 1024 * 1024, 6);
	await page
		.locator('input[type="file"]')
		.setInputFiles({ name: 'resumed.bin', mimeType: 'application/octet-stream', buffer });
	await expect(page.getByText('Failed: The connection dropped.')).toBeVisible({ timeout: 30_000 });
	await page.unroute(secondPart);
	await page.getByRole('button', { name: 'Retry resumed.bin' }).click();
	await expect(main(page).getByRole('rowheader', { name: 'resumed.bin' })).toBeVisible();
	expect(stored).toEqual(['1', '2', '3']);
});

/** Every way the page can ask for its file list again: as a page, as its data, as the list. */
const listAgain = (url: URL) =>
	/^\/buckets\/scratch(\/__data\.json|\/listing)?$/.test(url.pathname);
const textFile = (name: string) => ({
	name,
	mimeType: 'text/plain',
	buffer: Buffer.from(name)
});

test('a long outage keeps the failed file and its Retry beside one that was uploaded', async ({
	page,
	context,
	request
}) => {
	// The automatic retries alone wait 12 seconds.
	test.setTimeout(60_000);
	await page.goto('/buckets/scratch');
	await ready(page);
	const sent: string[] = [];
	page.on('response', (res) => {
		const url = new URL(res.url());
		if (url.pathname.endsWith('/upload/part') && res.ok()) sent.push(url.searchParams.get('n')!);
	});
	// Part 2 waits until the whole connection is gone.
	const offline = Promise.withResolvers<void>();
	await page.route(secondPart, async (route) => {
		await offline.promise;
		await route.abort();
	});
	const reached = page.waitForRequest((req) => secondPart(new URL(req.url())));
	const buffer = randomBytes(40 * 1024 * 1024);
	await page.locator('input[type="file"]').setInputFiles([
		{ name: 'before.txt', mimeType: 'text/plain', buffer: Buffer.from('before') },
		{ name: 'outage.bin', mimeType: 'application/octet-stream', buffer }
	]);
	await reached;
	await context.setOffline(true);
	offline.resolve();
	await expect(page.getByText('Failed: The connection dropped.')).toBeVisible({ timeout: 30_000 });
	const row = (name: string) => main(page).getByRole('rowheader', { name });
	const list = page.getByRole('listitem');
	await expect(page.getByText('could not be refreshed')).toBeVisible();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('scratch');
	await expect(list.filter({ hasText: 'before.txt' })).toContainText('Uploaded, 6 B');
	await expect(row('before.txt')).toHaveCount(0);

	await context.setOffline(false);
	await page.unroute(secondPart);
	// With the connection back, the list can still be unavailable.
	await page.route(listAgain, (route) => route.abort());
	await page.locator('input[type="file"]').setInputFiles({
		name: 'after.txt',
		mimeType: 'text/plain',
		buffer: Buffer.from('after')
	});
	await expect(list.filter({ hasText: 'after.txt' })).toContainText('Uploaded, 5 B');
	await expect(page.getByRole('button', { name: 'Retry outage.bin' })).toBeVisible();
	await page.unroute(listAgain);
	await page.getByRole('button', { name: 'Refresh the list' }).click();
	for (const name of ['before.txt', 'after.txt']) await expect(row(name)).toBeVisible();
	await expect(page.getByText('could not be refreshed')).toHaveCount(0);

	await page.getByRole('button', { name: 'Retry outage.bin' }).click();
	await expect(row('outage.bin')).toBeVisible();
	expect(sent).toEqual(['1', '2', '3']);
	const got = await request.get('/buckets/scratch/download?key=outage.bin');
	expect(buffer.equals(await got.body())).toBe(true);
});

test('files added while the list is still refreshed are uploaded at once', async ({ page }) => {
	await page.goto('/buckets/scratch');
	await ready(page);
	const answered = Promise.withResolvers<void>();
	await page.route(listAgain, async (route) => {
		await answered.promise;
		await route.continue().catch(() => {});
	});
	const asked = page.waitForRequest((req) => listAgain(new URL(req.url())));
	const input = page.locator('input[type="file"]');
	const list = page.getByRole('listitem');
	const row = (file: string) => main(page).getByRole('rowheader', { name: file });
	await input.setInputFiles(textFile('first.txt'));
	await asked;
	await input.setInputFiles([textFile('second.txt'), textFile('third.txt')]);
	for (const file of ['first.txt', 'second.txt', 'third.txt'])
		await expect(list.filter({ hasText: file })).toContainText('Uploaded');
	await expect(row('second.txt')).toHaveCount(0);
	answered.resolve();
	for (const file of ['first.txt', 'second.txt', 'third.txt'])
		await expect(row(file)).toBeVisible();
});

for (const [what, fail] of [
	['gets no answer', (route: Route) => route.abort()],
	['answers 500', (route: Route) => route.fulfill({ status: 500, body: 'no' })]
] as const)
	for (const [which, url] of [
		['every request for the list', listAgain],
		['only its data', (u: URL) => /\/(__data\.json|listing)$/.test(u.pathname)]
	] as const)
		test(`an upload stays reported when ${which} ${what}, and the list recovers`, async ({
			page
		}) => {
			await page.goto('/buckets/scratch');
			await ready(page);
			await page.route(url, fail);
			const input = page.locator('input[type="file"]');
			const list = page.getByRole('listitem');
			const row = (file: string) => main(page).getByRole('rowheader', { name: file });
			await input.setInputFiles(textFile('first.txt'));
			await expect(page.getByText('could not be refreshed')).toBeVisible();
			await expect(page.getByRole('heading', { level: 1 })).toHaveText('scratch');
			await expect(list.filter({ hasText: 'first.txt' })).toContainText('Uploaded, 9 B');
			await expect(row('first.txt')).toHaveCount(0);
			const refresh = page.getByRole('button', { name: 'Refresh the list' });
			await refresh.click();
			await expect(page.getByText('could not be refreshed')).toBeVisible();
			await page.unroute(url);
			await refresh.click();
			await expect(row('first.txt')).toBeVisible();
			await expect(page.getByText('could not be refreshed')).toHaveCount(0);
			await expect(list.filter({ hasText: 'first.txt' })).toContainText('Uploaded, 9 B');
		});

test('a list that takes long is said to be behind, and still comes in', async ({ page }) => {
	await page.clock.install();
	await page.goto('/buckets/scratch');
	await ready(page);
	const answered = Promise.withResolvers<void>();
	await page.route(listAgain, async (route) => {
		await answered.promise;
		await route.continue().catch(() => {});
	});
	const asked = page.waitForRequest((req) => listAgain(new URL(req.url())));
	await page.locator('input[type="file"]').setInputFiles(textFile('slow-list.txt'));
	await asked;
	const again = main(page).getByRole('button', { name: 'Refresh the list' });
	await expect(page.getByRole('listitem').filter({ hasText: 'slow-list.txt' })).toContainText(
		'Uploaded'
	);
	await expect(again).toHaveCount(0);
	await page.clock.fastForward(10_000);
	await expect(again).toBeVisible();
	answered.resolve();
	await expect(main(page).getByRole('rowheader', { name: 'slow-list.txt' })).toBeVisible();
	await expect(again).toHaveCount(0);
});

test('a small upload whose answer is lost shows in the list, beside a file left to retry', async ({
	page
}) => {
	test.setTimeout(60_000);
	await page.goto('/buckets/scratch');
	await ready(page);
	const object = (url: URL) => url.pathname === '/buckets/scratch/upload/object';
	let calls = 0;
	await page.route(object, async (route) => {
		// The first file is stored, but its answer never arrives; the second one is never sent.
		if (++calls === 1) expect((await route.fetch()).ok()).toBe(true);
		if (calls === 2) return route.continue();
		await route.abort();
	});
	const list = page.getByRole('listitem');
	const row = (file: string) => main(page).getByRole('rowheader', { name: file });
	await page
		.locator('input[type="file"]')
		.setInputFiles([textFile('lost.txt'), textFile('later.txt')]);
	await expect(list.filter({ hasText: 'lost.txt' })).toContainText('may have finished');
	await expect(list.filter({ hasText: 'later.txt' })).toContainText('The connection dropped.', {
		timeout: 30_000
	});
	await expect(row('lost.txt')).toBeVisible();
	await expect(row('later.txt')).toHaveCount(0);
	await page.unroute(object);
	await page.getByRole('button', { name: 'Retry later.txt' }).click();
	await expect(list.filter({ hasText: 'later.txt' })).toContainText('Uploaded, 9 B');
	await expect(row('later.txt')).toBeVisible();
	await expect(list.filter({ hasText: 'lost.txt' })).toContainText('may have finished');
});

const completed = (url: URL) => url.pathname === '/buckets/scratch/upload/complete';
const bigFile = (name: string) => ({
	name,
	mimeType: 'application/octet-stream',
	buffer: Buffer.alloc(16 * 1024 * 1024 + 1, 5)
});

test('an upload whose answer was lost is Uploaded only while its own file is there', async ({
	page,
	request
}) => {
	test.setTimeout(60_000);
	await page.goto('/buckets/scratch');
	await ready(page);
	const object = (name: string) => `${FAKE}/__test/object/scratch/${name}`;
	const change = [
		async () => {},
		() => request.post(object('swapped.bin')),
		() => request.delete(object('removed.bin'))
	];
	let lost = 0;
	const tried = new Map<string, number>();
	// Storage finishes each upload. Its first answer is lost, and the file changes before the next try.
	await page.route(completed, async (route) => {
		const { token } = route.request().postDataJSON() as { token: string };
		tried.set(token, (tried.get(token) ?? 0) + 1);
		if (tried.get(token)! > 1) return route.continue();
		expect((await route.fetch()).ok()).toBe(true);
		await change[lost++]!();
		await route.abort();
	});
	await page
		.locator('input[type="file"]')
		.setInputFiles(['same.bin', 'swapped.bin', 'removed.bin'].map(bigFile));
	const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
	const announced = page.locator('section', { hasText: 'Upload files' }).getByRole('status');
	await expect(announced).toHaveText('1 uploaded, 2 not confirmed.', { timeout: 30_000 });
	await expect(row('same.bin')).toContainText('Uploaded, 16');
	for (const name of ['swapped.bin', 'removed.bin']) {
		await expect(row(name)).toContainText('Not confirmed: ');
		await expect(row(name)).toContainText('Keep your original file');
	}
	expect([...tried.values()]).toEqual([2, 2, 2]);

	// Each starts again as a new upload, which never replaces the file that is there now.
	lost = 0;
	change.fill(async () => {});
	await page.getByRole('button', { name: 'Retry all 2 files' }).click();
	await expect(announced).toHaveText('1 uploaded, 1 failed.', { timeout: 30_000 });
	await expect(row('removed.bin')).toContainText('Uploaded, 16');
	await expect(row('swapped.bin')).toContainText('Give your file a different name');
	await expect(row('swapped.bin').getByRole('button')).toHaveCount(0);
	const kept = await request.get('/buckets/scratch/download?key=swapped.bin');
	expect(await kept.text()).toBe('of someone else');
	expect(
		((await (await request.get(`${FAKE}/__test/uploads`)).json()) as { open: number }).open
	).toBe(0);
});

test('an upload that storage forgot in a rebuild is not said to be gone', async ({
	page,
	request
}) => {
	test.setTimeout(60_000);
	await page.goto('/buckets/scratch');
	await ready(page);
	const forget = async (route: Route) => {
		expect((await route.fetch()).ok()).toBe(true);
		expect((await request.post(`${FAKE}/__test/forget`)).status()).toBe(204);
		await route.abort();
	};
	await page.route(completed, forget, { times: 1 });
	const file = bigFile('rebuilt.bin');
	await page.locator('input[type="file"]').setInputFiles(file);
	const row = page.getByRole('listitem').filter({ hasText: file.name });
	const announced = page.locator('section', { hasText: 'Upload files' }).getByRole('status');
	await expect(announced).toHaveText('0 uploaded, 1 not confirmed.', { timeout: 30_000 });
	await expect(row).toContainText(
		"Not confirmed: Storage cannot confirm that this upload's file is at this name now. It may be there, or it may have been replaced or deleted. Keep your original file, and check what is stored under this name."
	);
	const stored = async () =>
		(await (await request.get(`/buckets/scratch/download?key=${file.name}`)).body()).equals(
			file.buffer
		);
	expect(await stored()).toBe(true);
	await page.getByRole('button', { name: `Retry ${file.name}` }).click();
	await expect(announced).toHaveText('0 uploaded, 1 failed.');
	await expect(row).toContainText('already exists. Give your file a different name');
	expect(await stored()).toBe(true);
});

test('an upload with no answer at all is not confirmed, and Retry finds out', async ({
	page,
	request
}) => {
	// The automatic retries alone wait 12 seconds.
	test.setTimeout(60_000);
	await page.goto('/buckets/scratch');
	await ready(page);
	await page.route(completed, async (route) => {
		expect((await route.fetch()).ok()).toBe(true);
		await route.abort();
	});
	await page.locator('input[type="file"]').setInputFiles(bigFile('silent.bin'));
	const row = page.getByRole('listitem').filter({ hasText: 'silent.bin' });
	const announced = page.locator('section', { hasText: 'Upload files' }).getByRole('status');
	await expect(announced).toHaveText('0 uploaded, 1 not confirmed.', { timeout: 30_000 });
	await expect(row).toContainText('Not confirmed: The connection dropped. Keep your original file');
	await page.unroute(completed);
	await request.delete(`${FAKE}/__test/object/scratch/silent.bin`);
	await page.getByRole('button', { name: 'Retry silent.bin' }).click();
	await expect(row).toContainText('or it may have been replaced or deleted');
	await expect(announced).toHaveText('0 uploaded, 1 not confirmed.');
	await page.getByRole('button', { name: 'Retry silent.bin' }).click();
	await expect(announced).toHaveText('1 uploaded.');
	await expect(row).toContainText('Uploaded, 16');
});

test('a bucket with files and an unfinished upload offers no stop form', async ({
	page,
	request
}) => {
	const origin = { origin: 'http://127.0.0.1:4177' };
	await page.goto('/buckets/scratch');
	await ready(page);
	await page
		.locator('input[type="file"]')
		.setInputFiles({ name: 'kept.txt', mimeType: 'text/plain', buffer: Buffer.from('k') });
	await expect(page.getByText('Uploaded, 1 B')).toBeVisible();
	const started = await request.post('/buckets/scratch/upload', {
		data: { key: 'orphan.bin', size: 40 * 1024 * 1024 },
		headers: origin
	});
	expect(((await started.json()) as { method: string }).method).toBe('MULTIPART');
	expect(
		((await (await request.get(`${FAKE}/__test/uploads`)).json()) as { open: number }).open
	).toBe(1);
	expect((await request.post(`${FAKE}/__test/age-uploads`)).status()).toBe(204);
	await page.goto('/buckets/scratch/delete');
	await expect(page.getByText('This bucket still holds files')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Stop unfinished uploads' })).toHaveCount(0);
});

test('an unfinished upload left behind can be stopped from the delete page', async ({
	page,
	request
}) => {
	const origin = { origin: 'http://127.0.0.1:4177' };
	const start = await request.post('/buckets/scratch/upload', {
		data: { key: 'orphan.bin', size: 40 * 1024 * 1024 },
		headers: origin
	});
	expect(((await start.json()) as { method: string }).method).toBe('MULTIPART');
	await page.goto('/buckets/scratch/delete');
	await expect(page.getByText('may still be sending')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Stop unfinished uploads' })).toHaveCount(0);
	expect((await request.post(`${FAKE}/__test/age-uploads`)).status()).toBe(204);
	await page.goto('/buckets/scratch/delete');
	await expect(page.getByText('This bucket has unfinished uploads')).toBeVisible();
	await expect(page.getByText('stopping its uploads does not change that')).toBeVisible();
	await ready(page);
	await page.getByLabel('Stop the unfinished uploads in scratch').check();
	await page.getByRole('button', { name: 'Stop unfinished uploads' }).click();
	await expect(page).toHaveURL(/\/buckets\/scratch\/delete$/);
	const plan = page.getByText(
		'Delete scratch only if it has never held a file or a multipart upload.'
	);
	await expect(plan).toBeVisible();
	await page.getByLabel('Type scratch to confirm').fill('scratch');
	await page.getByRole('button', { name: 'Delete bucket' }).click();
	// The service keeps a bucket that ever opened an upload, and the page says why.
	await expect(page.getByText('The bucket "scratch" was not deleted.')).toBeVisible();
	await expect(page.getByText('Storage keeps every bucket that has ever held')).toBeVisible();
	await expect(plan).toBeVisible();
});

test('an upload address only works for what it was issued for', async ({ request }) => {
	const origin = { origin: 'http://127.0.0.1:4177' };
	const start = await request.post('/buckets/scratch/upload', {
		data: { key: 'a.txt', size: 3 },
		headers: origin
	});
	expect(start.status()).toBe(200);
	const { url } = (await start.json()) as { url: string };
	const token = new URL(url).searchParams.get('t')!;
	const put = (path: string, body: string) =>
		request.put(path, {
			data: Buffer.from(body),
			headers: { ...origin, 'content-type': 'text/plain' }
		});
	expect(
		(await put(`/buckets/files/upload/object?t=${encodeURIComponent(token)}`, 'abc')).status()
	).toBe(403);
	expect(
		(await put(`/buckets/scratch/upload/object?t=${encodeURIComponent(token)}`, 'abcd')).status()
	).toBe(400);
	expect(
		(await put(`/buckets/scratch/upload/object?t=${encodeURIComponent(token)}x`, 'abc')).status()
	).toBe(403);
	expect(
		(await put(`/buckets/scratch/upload/object?t=${encodeURIComponent(token)}`, 'abc')).status()
	).toBe(200);
	const cross = await request.post('/buckets/scratch/upload', {
		data: { key: 'b.txt', size: 1 },
		headers: { origin: 'https://evil.example' }
	});
	expect(cross.status()).toBe(403);
});

test('delete files only through the confirmation that lists them', async ({ page, request }) => {
	await page.goto('/buckets/files?prefix=docs/');
	await ready(page);
	await page.getByRole('checkbox', { name: 'Select readme.txt' }).check();
	await page.getByRole('button', { name: 'Delete selected' }).click();
	await expect(page).toHaveURL(
		/\/buckets\/files\/delete-files\?prefix=docs%2F&key=docs%2Freadme\.txt$/
	);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Delete 1 file from files');
	await expect(page.getByRole('rowheader', { name: 'docs/readme.txt' })).toBeVisible();
	const form = await page
		.locator('form[method="POST"]')
		.evaluate((f) =>
			Object.fromEntries([...new FormData(f as HTMLFormElement)].map(([k, v]) => [k, String(v)]))
		);
	const unconfirmed = await request.post(page.url(), {
		form: { ...form },
		headers: { origin: 'http://127.0.0.1:4177' },
		maxRedirects: 0
	});
	expect(unconfirmed.status()).toBe(400);
	const tampered = await request.post(page.url(), {
		form: { ...form, key: 'notes.txt', confirm: 'yes' },
		headers: { origin: 'http://127.0.0.1:4177' },
		maxRedirects: 0
	});
	expect(await tampered.text()).toContain('not valid');
	await page.getByLabel('I understand that this file is deleted for good.').check();
	await page.getByRole('button', { name: 'Delete 1 file' }).click();
	await expect(page).toHaveURL(/\/buckets\/files\?.*deleted=1/);
	await expect(page.getByText('1 file deleted.')).toBeVisible();
	await expect(main(page).getByRole('rowheader', { name: 'readme.txt' })).toHaveCount(0);
	await page.goto('/buckets');
	await expect(main(page).getByRole('link', { name: 'notes.txt' })).toHaveCount(0);
	await page.goto('/buckets/files');
	await expect(main(page).getByRole('rowheader', { name: 'notes.txt' })).toBeVisible();
});

test('open a bucket read-only, then allow changes', async ({ page }) => {
	await page.goto('/buckets/nntune/connect');
	await ready(page);
	await page.getByRole('button', { name: 'Open bucket' }).click();
	await expect(page).toHaveURL(/\/buckets\/nntune$/);
	await expect(page.getByText('Browse and download only')).toBeVisible();
	await expect(page.locator('input[type="file"]')).toHaveCount(0);
	await expect(page.getByRole('checkbox')).toHaveCount(0);
	await main(page).getByRole('link', { name: 'library/' }).click();
	await expect(main(page).getByRole('rowheader', { name: 'track.flac' })).toBeVisible();
	await page.getByRole('link', { name: 'Allow uploads and deletes' }).click();
	await ready(page);
	await page.getByRole('button', { name: 'Allow changes' }).click();
	await expect(page).toHaveURL(/\/buckets\/nntune$/);
	await expect(page.locator('input[type="file"]')).toHaveCount(1);
	await expect(page.getByRole('link', { name: 'Delete bucket' })).toHaveCount(0);
});

test('create an access key with per-bucket access, see the secret once, then revoke it', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/keys');
	const m = main(page);
	await expect(
		m.getByRole('row', { name: /AKVLCONSOLE0000000001.*Used by this console/ })
	).toBeVisible();
	await expect(m.getByRole('link', { name: 'Revoke key AKVLCONSOLE0000000001' })).toHaveCount(0);
	await page.goto('/keys/new');
	await ready(page);
	await expect(page.getByLabel('Name')).toHaveCount(0);
	await page.getByLabel('files').selectOption('read');
	await page.getByLabel('scratch').selectOption('read_write');
	await page.getByLabel('nntune').selectOption('read');
	await page.getByRole('button', { name: 'Create access key' }).click();
	const secret = page.locator('#key-secret');
	await expect(secret).toBeVisible();
	const id = (await page.getByRole('heading', { level: 2, name: /^Key AKVL/ }).innerText()).match(
		/AKVL[A-Z0-9]+/
	)![0];
	const title = 'Upload a test file with rclone';
	const command = page.getByLabel(title, { exact: true });
	const expected = rcloneFirstUpload({
		id,
		endpoint: await page.locator('#key-endpoint').innerText(),
		bucket: 'scratch'
	});
	await expect(command).toBeVisible();
	const rendered = await command.textContent();
	expect(rendered?.includes(await secret.innerText())).toBe(false);
	expect(rendered).toBe(expected);
	await page.getByRole('button', { name: `Copy ${title}`, exact: true }).click();
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
	await page.goto('/keys');
	const row = m.getByRole('row', { name: new RegExp(id) });
	await expect(row).toContainText('Read and write: scratch');
	await expect(row).toContainText('Read only: files, nntune');
	await expect(page.locator('#key-secret')).toHaveCount(0);
	await m.getByRole('link', { name: `Revoke key ${id}` }).click();
	await expect(page.getByText('Tools that use it stop working at once')).toBeVisible();
	await ready(page);
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: /Revoke/ }).click();
	await expect(page).toHaveURL(new RegExp(`/keys\\?revoked=${id}$`));
	await expect(m.getByRole('row', { name: new RegExp(id) })).toHaveCount(0);
});

for (const [label, access] of [
	['read-only access', 'read'],
	['write access to multiple buckets', 'read_write']
] as const) {
	test(`the key reveal omits the first-upload command for ${label}`, async ({ page }) => {
		await page.goto('/keys/new');
		await ready(page);
		await page.getByLabel('files').selectOption(access);
		await page.getByLabel('scratch').selectOption(access);
		await page.getByRole('button', { name: 'Create access key' }).click();
		await expect(page.locator('#key-secret')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Upload a test file with rclone' })).toHaveCount(
			0
		);
	});
}

test("the console's own key cannot be revoked, not even by a crafted request", async ({
	page,
	request
}) => {
	const res = await page.goto('/keys/AKVLCONSOLE0000000001/revoke');
	expect(res?.status()).toBe(403);
	const post = await request.post('/keys/AKVLCONSOLE0000000001/revoke', {
		form: { confirm: 'yes' },
		headers: { origin: 'http://127.0.0.1:4177' },
		maxRedirects: 0
	});
	expect(post.status()).toBe(403);
	await page.goto('/keys');
	await expect(main(page).getByRole('row', { name: /AKVLCONSOLE0000000001/ })).toBeVisible();
});

test('storage that names no file versions still takes uploads, and no delete', async ({
	page,
	request
}) => {
	expect((await request.post(`${FAKE}/__test/old`)).status()).toBe(204);
	await page.goto('/buckets/files');
	await ready(page);
	await page
		.locator('input[type="file"]')
		.setInputFiles({ name: 'new.txt', mimeType: 'text/plain', buffer: Buffer.from('new') });
	await expect(page.getByText('Uploaded, 3 B')).toBeVisible();
	const refused = await page.goto('/buckets/files/delete-files?key=new.txt');
	expect(refused?.status()).toBe(501);
	await expect(page.getByText('nothing was deleted or moved', { exact: false })).toBeVisible();
	await page.goto('/buckets/files');
	await expect(page.getByText('new.txt', { exact: true })).toBeVisible();
});

const crowd = async (request: APIRequestContext, kind: 'keys' | 'first-keys' | 'buckets') =>
	expect((await request.post(`${FAKE}/__test/crowd/${kind}`)).status()).toBe(204);
const UNREAD_KEY = 'AKVLZZZZZZZZZZZZ0080';

test('past the key list cap, a revoke is confirmed and the list says it is incomplete', async ({
	page,
	request
}) => {
	const id = 'AKVLOWNERKEY00000002';
	const revoked = page.getByRole('status').filter({ hasText: 'Key revoked' });
	await crowd(request, 'keys');
	await page.goto(`/keys/${id}/revoke`);
	await ready(page);
	await page.getByRole('checkbox').check();
	await page.getByRole('button', { name: /Revoke/ }).click();
	await page.waitForURL(/\/keys\?/);
	const calls = (await (await request.get(`${FAKE}/__test/calls`)).json()) as string[];
	expect(calls.filter((c) => c.startsWith('DELETE'))).toEqual([`DELETE /_admin/keys/${id}`]);
	await expect(revoked).toContainText(`Requests signed with ${id} are refused from now on.`);
	await expect(page.getByText('Not every key is shown')).toBeVisible();
	await expect(main(page).getByRole('row', { name: new RegExp(id) })).toHaveCount(0);
	await page.reload();
	await expect(revoked).toBeVisible();

	// The proof covers the key it was made for and no other.
	await page.goto(page.url().replace(id, UNREAD_KEY));
	await expect(page.getByText('Not every key is shown')).toBeVisible();
	await expect(revoked).toHaveCount(0);
});

test('past the key list cap, no count passes for complete and no address proves a revoke', async ({
	page,
	request
}) => {
	const m = main(page);
	await crowd(request, 'keys');
	await page.goto('/');
	await expect(m.getByText('60+ access keys')).toBeVisible();
	await page.goto(`/keys?revoked=${UNREAD_KEY}`);
	await expect(m.getByText('60+', { exact: true })).toBeVisible();
	await expect(m.getByText('Not every key is shown')).toBeVisible();
	await expect(m.getByText('Key revoked')).toHaveCount(0);
	const refused = await page.goto(`/keys/${UNREAD_KEY}/revoke`);
	expect(refused?.status()).toBe(500);
	await expect(page.getByText(`did not find the access key "${UNREAD_KEY}"`)).toBeVisible();
	await page.goto('/buckets/scratch/delete');
	await expect(m.getByText('there are too many to count')).toBeVisible();
});

test('past the key list cap, the console still opens its buckets when its own key was not read', async ({
	page,
	request
}) => {
	const m = main(page);
	await crowd(request, 'first-keys');
	expect((await page.goto('/'))?.status()).toBe(200);
	await expect(m.getByText('In 3 buckets, with 60+ access keys')).toBeVisible();
	await page.goto('/buckets');
	await expect(m.getByRole('link', { name: 'Open nntune in the console' })).toBeVisible();
	await expect(m.getByRole('link', { name: 'Open files in the console' })).toHaveCount(0);
	await page.goto('/buckets/files');
	await expect(m.getByText('notes.txt', { exact: true })).toBeVisible();
	await page.goto('/keys/new');
	await expect(page.getByRole('button', { name: 'Create access key' })).toBeVisible();
});

for (const [when, kind] of [
	['under the key list cap', null],
	['with the console key past the key list cap', 'first-keys']
] as const) {
	test(`${when}, read-only and writable buckets each show and get their own access`, async ({
		page,
		request
	}) => {
		const m = main(page);
		const picker = page.locator('input[type="file"]');
		const readOnly = page.getByText('Browse and download only');
		const file = { mimeType: 'text/plain', buffer: Buffer.from('new') };
		const grants = async () => {
			const own = await request.get(
				`${FAKE}/_admin/keys?after=${STORAGE.consoleKeyId.slice(0, -1)}`,
				{ headers: { authorization: `Bearer ${STORAGE.adminToken}` } }
			);
			const { keys } = (await own.json()) as {
				keys: { access_key_id: string; grants: { bucket: string; perm: string }[] }[];
			};
			expect(keys[0]!.access_key_id).toBe(STORAGE.consoleKeyId);
			return Object.fromEntries(keys[0]!.grants.map((g) => [g.bucket, g.perm]));
		};
		const writes = async () => {
			const calls = (await (await request.get(`${FAKE}/__test/calls`)).json()) as string[];
			return calls.filter((c) => !/^(GET|HEAD) /.test(c));
		};
		const startUpload = (bucket: string) =>
			request.post(`/buckets/${bucket}/upload`, {
				data: { key: 'crafted.txt', size: 3 },
				headers: { origin: 'http://127.0.0.1:4177' }
			});

		await page.goto('/buckets/nntune/connect');
		await ready(page);
		await page.getByRole('button', { name: 'Open bucket' }).click();
		await expect(readOnly).toBeVisible();
		if (kind) await crowd(request, kind);
		const before = await writes();

		await page.goto('/buckets/nntune?prefix=library/');
		await expect(readOnly).toBeVisible();
		await expect(picker).toHaveCount(0);
		await expect(page.getByRole('checkbox')).toHaveCount(0);
		const link = m.getByRole('link', { name: 'Download track.flac' });
		const download = await request.get((await link.getAttribute('href'))!);
		expect(await download.text()).toBe('fake audio');
		expect((await startUpload('nntune')).status()).toBe(403);

		await page.goto('/buckets/files?prefix=docs/');
		await ready(page);
		await expect(readOnly).toHaveCount(0);
		expect(await writes()).toEqual(before);
		await picker.setInputFiles({ name: 'new.txt', ...file });
		await expect(page.getByText('Uploaded, 3 B')).toBeVisible();
		await page.goto('/buckets/files?prefix=docs/');
		await ready(page);
		await page.getByRole('checkbox', { name: 'Select new.txt' }).check();
		await page.getByRole('button', { name: 'Delete selected' }).click();
		await page.getByLabel('I understand that this file is deleted for good.').check();
		await page.getByRole('button', { name: 'Delete 1 file' }).click();
		await expect(page.getByText('1 file deleted.')).toBeVisible();
		await expect(m.getByRole('rowheader', { name: 'new.txt' })).toHaveCount(0);
		expect(await grants()).toEqual({ files: 'rw', scratch: 'rw', nntune: 'ro' });

		await page.goto('/buckets/nntune');
		await page.getByRole('link', { name: 'Allow uploads and deletes' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Allow changes in nntune');
		await ready(page);
		expect(await grants()).toEqual({ files: 'rw', scratch: 'rw', nntune: 'ro' });
		await page.getByRole('button', { name: 'Allow changes' }).click();
		await expect(page).toHaveURL(/\/buckets\/nntune$/);
		await expect(readOnly).toHaveCount(0);
		await ready(page);
		await picker.setInputFiles({ name: 'new.txt', ...file });
		await expect(page.getByText('Uploaded, 3 B')).toBeVisible();
		expect(await grants()).toEqual({ files: 'rw', scratch: 'rw', nntune: 'rw' });
		expect(await writes()).toEqual([
			...before,
			'PUT /files/docs/new.txt',
			'POST /files',
			`POST /_admin/keys/${STORAGE.consoleKeyId}/grants`,
			'PUT /nntune/new.txt'
		]);
	});
}

test('past the usage cap, pages say which figures are incomplete and why', async ({
	page,
	request
}) => {
	const m = main(page);
	await crowd(request, 'buckets');
	for (const path of ['/usage', '/', '/buckets', '/buckets/scratch']) {
		await page.goto(path);
		await expect(m.getByText(/recount|being counted/), path).toHaveCount(0);
		await expect(m.getByText('more buckets than the console can add up'), path).toBeVisible();
	}
	await page.goto('/buckets');
	await expect(m.getByText('2 buckets', { exact: true })).toBeVisible();
	await page.goto('/usage');
	await expect(m.getByText('In 60+ buckets', { exact: true })).toBeVisible();
	await page.goto('/');
	await expect(m.getByText('In 61+ buckets')).toBeVisible();
	await expect(m.getByText('UTC. Stored amounts and file counts leave')).toBeVisible();
	// This bucket was counted before the cut, so its figure is whole.
	await page.goto('/buckets/files');
	await expect(m.getByText(/ in 234 files\. Created/)).toBeVisible();
});

test('a recount is still reported as one, and whole figures carry no warning', async ({
	page,
	request
}) => {
	const m = main(page);
	const texts = {
		'/usage': 'Stored amounts are being recounted after an update',
		'/': 'Stored amounts are still being recounted',
		'/buckets/files': 'so far (still being counted)'
	};
	for (const path of Object.keys(texts)) {
		await page.goto(path);
		await expect(m.locator('h1'), path).toBeVisible();
		await expect(m.getByText(/recount|being counted|can add up/), path).toHaveCount(0);
	}
	expect((await request.post(`${FAKE}/__test/recount`)).status()).toBe(204);
	for (const [path, text] of Object.entries(texts)) {
		await page.goto(path);
		await expect(m.getByText(text), path).toBeVisible();
		await expect(m.getByText('can add up'), path).toHaveCount(0);
	}
	await crowd(request, 'buckets');
	for (const path of ['/usage', '/']) {
		await page.goto(path);
		await expect(m.getByText(texts[path as '/']), path).toBeVisible();
		await expect(m.getByText('can add up'), path).toBeVisible();
	}
});

test('usage shows stored amounts only, and the workspace cannot be deleted', async ({
	page,
	request
}) => {
	await page.goto('/usage');
	await expect(page.getByText('Stored amounts only')).toBeVisible();
	await expect(main(page).getByRole('link', { name: 'files', exact: true })).toBeVisible();
	await expect(main(page).getByRole('link', { name: 'nntune', exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Download CSV' })).toHaveCount(0);
	await main(page).getByRole('link', { name: 'nntune', exact: true }).click();
	await expect(page).toHaveURL(/\/buckets\/nntune\/connect$/);
	expect((await request.get('/billing')).status()).toBe(404);
	await page.goto('/usage');
	expect((await request.get('/usage/export.csv')).status()).toBe(404);
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Delete workspace' })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Demo data' })).toHaveCount(0);
	expect((await request.get('/settings/delete-workspace')).status()).toBe(404);
	expect((await request.get('/settings/reset-demo')).status()).toBe(404);
	const del = await request.post('/settings/delete-workspace', {
		form: { confirm: 'ws_0' },
		headers: { origin: 'http://127.0.0.1:4177' },
		maxRedirects: 0
	});
	expect(del.status()).toBe(404);
	expect((await request.get('/demo-files/files/notes.txt?expires=9999999999')).status()).toBe(404);
	const calls = (await (await request.get(`${FAKE}/__test/calls`)).json()) as string[];
	expect(calls.filter((c) => c.includes('/_admin/status'))).toEqual([]);
});

const PAGES0 = [
	'/',
	'/buckets',
	'/buckets/files',
	'/buckets/files?prefix=many/',
	'/buckets/files/delete-files?key=notes.txt&key=docs/readme.txt',
	'/buckets/files/delete',
	'/buckets/scratch/delete',
	'/buckets/nntune/connect',
	'/keys',
	'/keys/new',
	'/usage',
	'/settings'
];

for (const path of PAGES0) {
	test(`tenant0 ${path}: one h1, a title, headers, no console errors`, async ({ page }) => {
		const problems: string[] = [];
		page.on('console', (msg) => {
			if (msg.type() === 'error' || msg.type() === 'warning') problems.push(msg.text());
		});
		page.on('pageerror', (e) => problems.push(e.message));
		const res = await page.goto(path);
		expect(res?.status()).toBe(200);
		const h = res!.headers();
		expect(h['cache-control']).toBe('private, no-store');
		expect(h['x-robots-tag']).toBe('noindex');
		expect(h['content-security-policy'] ?? '').toMatch(/script-src 'self' 'nonce-[^']+'/);
		await expect(page.locator('h1')).toHaveCount(1);
		expect((await page.title()).endsWith(': Kofra console')).toBe(true);
		const text = (await page.locator('body').innerText()).toLowerCase();
		for (const word of ['backend', 'mock', 'tenant'])
			expect(text, `${path} says "${word}"`).not.toContain(word);
		expect(problems).toEqual([]);
	});
	for (const theme of THEMES) {
		for (const vp of VIEWPORTS) {
			test(`tenant0 axe ${path} ${theme} ${vp.name}`, async ({ browser }) => {
				const context = await browser.newContext({
					viewport: { width: vp.width, height: vp.height },
					colorScheme: theme,
					baseURL: 'http://127.0.0.1:4177'
				});
				const page = await context.newPage();
				await page.goto(path);
				await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
				const menu = page.getByRole('button', { name: 'Menu' });
				if (await menu.isVisible()) await menu.click();
				const results = await new AxeBuilder({ page })
					.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
					.analyze();
				const serious = results.violations.filter(
					(v) => v.impact === 'serious' || v.impact === 'critical'
				);
				expect(
					serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
				).toEqual([]);
				await context.close();
			});
		}
	}
}
