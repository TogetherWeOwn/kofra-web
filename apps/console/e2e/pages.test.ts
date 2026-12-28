import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import seller from '../../../packages/billing-policy/seller-defaults.json' with { type: 'json' };
import { hasSellerPlaceholder } from '../../../packages/billing-policy/seller-validation.mjs';
import { PAGES, THEMES, VIEWPORTS } from './pages';

for (const path of PAGES) {
	test(`${path}: one h1, a title, security headers, no console errors`, async ({ page }) => {
		const problems: string[] = [];
		page.on('console', (m) => {
			if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
		});
		page.on('pageerror', (e) => problems.push(e.message));
		const response = await page.goto(path);
		expect(response?.status()).toBe(200);
		expect(hasSellerPlaceholder(await response!.text())).toBe(false);
		const footer = page.getByRole('contentinfo');
		await expect(footer).toHaveText(`© ${seller.COPYRIGHT_YEAR} ${seller.SELLER_LEGAL_NAME}`);
		const h = response!.headers();
		expect(h['x-robots-tag']).toBe('noindex');
		expect(h['cache-control']).toBe('private, no-store');
		expect(h['x-content-type-options']).toBe('nosniff');
		const csp = h['content-security-policy'] ?? '';
		expect(csp).toMatch(/script-src 'self' 'nonce-[^']+'/);
		expect(csp).toContain("style-src 'self';");
		expect(csp).toContain("frame-ancestors 'none'");
		await expect(page.locator('h1')).toHaveCount(1);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		expect((await page.title()).endsWith(': Kofra console')).toBe(true);
		await page.locator('html[data-ready]').waitFor({ state: 'attached' });
		const to = path === '/' ? '/settings' : '/';
		await page.locator(`a[href="${to}"]`).first().click();
		await expect(page).toHaveURL(new RegExp(`${to === '/' ? '/' : '/settings'}$`));
		expect(problems).toEqual([]);
	});
}

for (const path of PAGES) {
	for (const theme of THEMES) {
		for (const vp of VIEWPORTS) {
			test(`axe ${path} ${theme} ${vp.name}`, async ({ browser }) => {
				const context = await browser.newContext({
					viewport: { width: vp.width, height: vp.height },
					colorScheme: theme
				});
				const page = await context.newPage();
				await page.goto(path);
				await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
				await page
					.locator('details')
					.evaluateAll((els) => els.forEach((d) => d.setAttribute('open', '')));
				const menu = page.getByRole('button', { name: 'Menu' });
				if (await menu.isVisible()) await menu.click();
				const results = await new AxeBuilder({ page })
					.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
					.analyze();
				const serious = results.violations.filter(
					(v) => v.impact === 'serious' || v.impact === 'critical'
				);
				const minor = results.violations.filter((v) => !serious.includes(v));
				if (minor.length)
					console.log(`axe minor ${path} ${theme} ${vp.name}:`, minor.map((v) => v.id).join(', '));
				expect(
					serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
				).toEqual([]);
				await context.close();
			});
		}
	}
}

test('static assets and errors are not indexable either', async ({ page, request }) => {
	await page.goto('/');
	const src = await page
		.locator('link[href*="/_app/immutable/"], script[src*="/_app/immutable/"]')
		.first()
		.evaluate((el) => el.getAttribute('href') ?? el.getAttribute('src'));
	const asset = await request.get(new URL(src!, page.url()).href);
	expect(asset.status()).toBe(200);
	expect(asset.headers()['x-robots-tag']).toContain('noindex');
	const robots = await request.get('/robots.txt');
	expect(await robots.text()).toContain('Allow: /');
	expect(robots.headers()['x-robots-tag']).toContain('noindex');
	const missing = await request.get('/this-path-does-not-exist');
	expect(missing.status()).toBe(404);
	expect(missing.headers()['x-robots-tag']).toContain('noindex');
});

test('an API error page shares a copyable support reference', async ({ context, page }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const missingBucket = await page.goto('/buckets/missing-bucket-for-support');
	expect(missingBucket?.status()).toBe(404);
	const reference = page.locator('main code');
	await expect(reference).toHaveText(/^req_[a-z0-9_-]+$/i);
	await page.locator('html[data-ready]').waitFor();
	await page.getByRole('button', { name: 'Copy Support reference' }).click();
	await expect
		.poll(async () => page.evaluate(() => navigator.clipboard.readText()))
		.toBe(await reference.innerText());

	await page.goto('/this-path-does-not-exist');
	await expect(page.getByText('Support reference')).toHaveCount(0);
});

test('a refused form shows the support reference alongside the error', async ({ page }) => {
	await page.goto('/buckets?create');
	await page.locator('html[data-ready]').waitFor();
	await page.getByLabel('Bucket name').fill('projects');
	await page.getByRole('button', { name: 'Create bucket' }).click();
	const form = page.locator('form').filter({ has: page.getByLabel('Bucket name') });
	await expect(form.getByLabel('Bucket name')).toHaveAttribute('aria-invalid', 'true');
	await expect(form.locator('code').filter({ hasText: /^req_[a-z0-9_-]+$/i })).toBeVisible();
	await expect(form.getByRole('button', { name: 'Copy Support reference' })).toBeVisible();
});

test('no customer-facing page names how storage works behind the scenes', async ({ page }) => {
	for (const path of PAGES) {
		await page.goto(path);
		const text = (await page.locator('body').innerText()).toLowerCase();
		for (const word of ['backend', 'mock'])
			expect(text, `${path} says "${word}"`).not.toContain(word);
	}
});

test('every console page fits at 390 px and 320 px with a 63-character bucket name', async ({
	page
}) => {
	const longBucket = 'w'.repeat(63);
	const longKey = 'k'.repeat(64);
	const longFile = `${'f'.repeat(63)}.txt`;
	const deletedBucket = 'z'.repeat(63);

	await page.goto('/buckets?create');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.getByLabel('Bucket name').fill(longBucket);
	await page.getByRole('button', { name: 'Create bucket' }).click();
	await expect(page).toHaveURL(`/buckets/${longBucket}?created=1`);

	const overflows: string[] = [];
	const checkFit = async (label: string, controls: string[] = []) => {
		for (const width of [390, 320] as const) {
			await page.setViewportSize({ width, height: 844 });
			const { scrollWidth, clipped } = await page.evaluate(
				({ maxWidth, selectors }) => {
					const out: string[] = [];
					for (const selector of selectors) {
						const el = document.querySelector(selector);
						if (!el) {
							out.push(`${selector} missing`);
							continue;
						}
						const rect = el.getBoundingClientRect();
						if (rect.left < 0 || rect.right > maxWidth) {
							out.push(`${selector} right=${Math.ceil(rect.right)}px`);
						}
					}
					return { scrollWidth: document.documentElement.scrollWidth, clipped: out };
				},
				{ maxWidth: width, selectors: controls }
			);
			if (scrollWidth > width) overflows.push(`${label} at ${width}px: ${scrollWidth}px`);
			for (const item of clipped) overflows.push(`${label} at ${width}px (${item})`);
		}
	};

	await checkFit(`/buckets/${longBucket}?created=1`);

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/keys/new?bucket=${longBucket}`);
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await checkFit(`/keys/new?bucket=${longBucket}`, [
		'#name',
		`select[name="access:${longBucket}"]`
	]);

	await page.getByLabel('Name (optional)').fill(longKey);
	await page.getByRole('combobox', { name: longBucket }).selectOption('read');
	await page.getByRole('button', { name: 'Create access key' }).click();
	await expect(page.getByText('Copy the secret now')).toBeVisible();
	const keyId = await page.locator('#key-id').innerText();
	await checkFit('/keys/new (reveal)');

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/buckets/${longBucket}/delete`);
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await expect(page.locator('label[for="confirm"] code')).toHaveText(longBucket);
	await checkFit(`/buckets/${longBucket}/delete`, ['#confirm', 'label[for="confirm"] code']);

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/buckets/${longBucket}`);
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	await page.locator('input[type="file"]').setInputFiles({
		name: longFile,
		mimeType: 'text/plain',
		buffer: Buffer.from('test')
	});
	await expect(page.getByRole('rowheader', { name: longFile })).toBeVisible();
	await checkFit(`/buckets/${longBucket}`);

	const paths = [
		...PAGES,
		`/buckets/${longBucket}/delete`,
		`/buckets?deleted=${deletedBucket}`,
		`/keys/${keyId}/revoke`
	];
	for (const path of paths) {
		await page.setViewportSize({ width: 390, height: 844 });
		const response = await page.goto(path);
		expect(response?.status(), path).toBe(200);
		await page.locator('html[data-ready]').waitFor({ state: 'attached' });
		if (path === '/buckets') {
			await expect(page.getByRole('link', { name: longBucket, exact: true })).toBeVisible();
		}
		await checkFit(path, path === '/buckets' ? [`a[href="/buckets/${longBucket}"]`] : []);
		if (path === '/keys' || path === '/buckets') {
			const names =
				path === '/keys'
					? ['laptop-read-only', 'photo-sync', 'nightly-backup']
					: ['family-photos', 'media-archive'];
			for (const width of [320, 390, 641, 700, 901, 1280] as const) {
				await page.setViewportSize({ width, height: 844 });
				const { scrollWidth, wrapped } = await page.evaluate((labels) => {
					const out: string[] = [];
					const found = new Set<string>();
					for (const th of document.querySelectorAll('tbody th')) {
						const text = th.textContent?.trim() ?? '';
						if (!labels.includes(text)) continue;
						found.add(text);
						const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
						for (let node = walker.nextNode(); node; node = walker.nextNode()) {
							const raw = node.textContent ?? '';
							const start = raw.search(/\S/);
							if (start < 0) continue;
							const range = document.createRange();
							range.setStart(node, start);
							range.setEnd(node, raw.trimEnd().length);
							const lines = [...range.getClientRects()].filter((r) => r.width > 0).length;
							if (lines > 1) out.push(`${text} (${lines} lines)`);
						}
					}
					for (const label of labels) {
						if (!found.has(label)) out.push(`${label} missing`);
					}
					return { scrollWidth: document.documentElement.scrollWidth, wrapped: out };
				}, names);
				if (scrollWidth > width) overflows.push(`${path} at ${width}px: ${scrollWidth}px`);
				for (const item of wrapped) overflows.push(`${path} at ${width}px wrapped ${item}`);
			}
		}
	}

	expect(overflows).toEqual([]);
});

test('Revoke stays fully visible for a single short key on phones', async ({ page }) => {
	await page.goto('/keys');
	await page.locator('html[data-ready]').waitFor({ state: 'attached' });
	for (const name of ['laptop-read-only', 'nightly-backup']) {
		await page.getByRole('link', { name: `Revoke key ${name}` }).click();
		await page.getByRole('checkbox').check();
		await page.getByRole('button', { name: 'Revoke key' }).click();
		await page.waitForURL('**/keys?revoked=*');
	}
	await page.goto('/keys');
	await expect(page.getByRole('rowheader')).toHaveText(['photo-sync']);
	await page.evaluate(() => document.fonts.ready.then(() => true));
	const revoke = page.getByRole('link', { name: 'Revoke key photo-sync' });
	for (const width of [375, 390, 432]) {
		await page.setViewportSize({ width, height: 844 });
		await expect.soft(revoke, `Revoke at ${width}px`).toBeInViewport({ ratio: 1 });
	}
});
