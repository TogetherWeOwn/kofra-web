import { expect, test } from '@playwright/test';
import { checkJsonLd } from '../src/lib/schema-check';
import { PAGES } from './pages';
import { TWIN_LINK_SELECTOR, missingTwinLinks } from './twin-links';

const ORIGIN = 'https://kofra.app';
const twinOf = (path: string) => (path === '/' ? '/index.md' : `${path}.md`);

test('www permanently redirects pages and static assets to the apex', async ({
	request,
	baseURL
}) => {
	const home = await request.get('/');
	const asset = (await home.text()).match(/href="\.?(\/_app\/[^"]+\.css)"/)?.[1];
	expect(asset).toBeTruthy();
	for (const url of ['/docs?ref=example', '//example.com/path?ref=example', asset!]) {
		const response = await request.get(`${baseURL}${url}`, {
			headers: { host: 'www.kofra.app' },
			maxRedirects: 0
		});
		expect(response.status()).toBe(301);
		expect(response.headers()['location']).toBe(`${ORIGIN}${url}`);
	}
});

for (const path of PAGES) {
	test(`${path}: canonical, social tags, valid JSON-LD and a Markdown twin`, async ({
		page,
		request
	}) => {
		await page.goto(path);
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}${path}`);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		for (const prop of ['og:title', 'og:description', 'og:url', 'og:image', 'og:type']) {
			await expect(page.locator(`meta[property="${prop}"]`), prop).toHaveCount(1);
		}
		await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
			'content',
			'summary_large_image'
		);

		const blocks = await page
			.locator('script[type="application/ld+json"]')
			.evaluateAll((els) => els.map((e) => e.textContent ?? ''));
		expect(blocks).toHaveLength(1);
		expect(checkJsonLd(JSON.parse(blocks[0]!))).toEqual([]);

		const alt = page.locator('link[rel="alternate"][type="text/markdown"]');
		await expect(alt).toHaveAttribute('href', twinOf(path));
		const twin = await request.get(twinOf(path));
		expect(twin.status()).toBe(200);
		expect(twin.headers()['content-type']).toContain('text/markdown');
		const md = await twin.text();
		const h1 = (await page.locator('h1').textContent())?.trim();
		expect(md).toContain(`\n# ${h1}\n`);
		const flat = md
			.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
			.replace(/[*`]/g, '')
			.replace(/\s+/g, ' ');
		const shown = await page
			.locator(
				'main :is(h2, h3, [role="note"], p, tr, li:not(:has(p, div, h3, h4, ul, ol))):not([data-twin-skip], [data-twin-skip] *)'
			)
			.evaluateAll((els) =>
				els.map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)
			);
		for (const text of shown) {
			const plain = text.replace(/[*`\s|\\]/g, '');
			expect.soft(flat.replace(/[\s|\\]/g, ''), `${path}: "${text}"`).toContain(plain);
		}
		const hrefs = await page
			.locator(TWIN_LINK_SELECTOR)
			.evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
		expect
			.soft(missingTwinLinks(md, path, hrefs, ORIGIN), `${path}: missing twin links`)
			.toEqual([]);
		expect(twin.headers()['link']).toBe(`<${ORIGIN}${path}>; rel="canonical"`);
		expect(twin.headers()['x-robots-tag']).toBe('noindex');

		const negotiated = await request.get(path, { headers: { accept: 'text/markdown' } });
		expect(negotiated.status()).toBe(200);
		expect(negotiated.headers()['content-type']).toContain('text/markdown');
		expect(negotiated.headers()['vary']).toContain('Accept');
		expect(await negotiated.text()).toBe(md);
		expect(negotiated.headers()['x-robots-tag']).toBe('noindex');

		expect(negotiated.headers()['link']).toBe(`<${ORIGIN}${path}>; rel="canonical"`);

		const html = await request.get(path, { headers: { accept: 'text/html,*/*;q=0.8' } });
		expect(html.headers()['content-type']).toContain('text/html');
		expect(html.headers()['vary']).toContain('Accept');
	});
}

test('twin link selector excludes data-twin-skip controls and keeps unskipped duplicates', async ({
	page
}) => {
	await page.setContent(`
		<header><a href="/outside-header">Header</a></header>
		<main>
			<a href="/pricing">Pricing</a>
			<a href="${ORIGIN}/pricing">Pricing absolute</a>
			<a href="/direct-skip" data-twin-skip>Direct skip</a>
			<section data-twin-skip>
				<p><a href="/nested-skip">Nested skip</a></p>
				<p><a href="/docs">Skipped docs</a></p>
			</section>
			<a href="/docs">Visible docs</a>
		</main>
		<footer><a href="/outside-footer">Footer</a></footer>
	`);
	const hrefs = await page
		.locator(TWIN_LINK_SELECTOR)
		.evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
	expect(hrefs).toEqual(['/pricing', `${ORIGIN}/pricing`, '/docs']);
	expect(
		missingTwinLinks(`[Pricing](${ORIGIN}/pricing)\n\n[Docs](${ORIGIN}/docs)`, '/', hrefs, ORIGIN)
	).toEqual([]);
	expect(missingTwinLinks(`[Pricing](${ORIGIN}/pricing)`, '/', hrefs, ORIGIN)).toEqual([
		`${ORIGIN}/docs`
	]);
});

test('homepage recovery evidence links to the measured drill in HTML and Markdown', async ({
	page,
	request
}) => {
	const path = '/benchmarks#recovery-from-long-term-storage';
	const result = '30 of 30 objects recovered from long-term storage matched';
	const label = 'storage recovery drill results';
	await page.goto('/');
	const security = page.getByRole('region', { name: 'Security and data integrity' });
	const proof = security.getByText(result, { exact: false });
	await expect(proof).toContainText('November 20, 2026');
	const link = proof.getByRole('link', { name: label });
	await expect(link).toHaveAttribute('href', path);
	await link.click();
	await expect(page).toHaveURL(path);
	await expect(page.locator('#recovery-from-long-term-storage')).toHaveText(
		'Recovery from long-term storage'
	);

	const markdown = await request.get('/index.md');
	await expect(markdown).toBeOK();
	const text = await markdown.text();
	expect(text).toContain(result);
	expect(text).toContain(`[${label}](${ORIGIN}${path})`);
	const negotiated = await request.get('/', { headers: { accept: 'text/markdown' } });
	await expect(negotiated).toBeOK();
	expect(await negotiated.text()).toBe(text);
});

test('pricing shows the planned rate and terms while checkout is pending', async ({
	page,
	request
}) => {
	await page.goto('/pricing');
	const payg = page.getByRole('region', { name: 'How pay-as-you-go billing works' });
	await expect(
		payg.getByText('Planned pay-as-you-go rate: $7.49 per TB per month', { exact: false })
	).toBeVisible();
	await expect(payg.getByText(/no threshold billing/)).toBeVisible();
	await expect(payg.getByText(/no free tier/)).toBeVisible();
	const prepaid = page.getByRole('region', { name: 'Prepaid capacity plans', exact: true });
	await expect(
		prepaid.getByText(/1-year, 2-year or 3-year term.*first-year discount/)
	).toBeVisible();
	await expect(prepaid.getByRole('link').or(prepaid.getByRole('button'))).toHaveCount(0);
	expect(await prepaid.textContent()).not.toMatch(/[$]\d/);
	const blocks = page.getByRole('region', { name: 'Founding Storage Blocks', exact: true });
	await expect(blocks.getByText(/Founders plan.*limited number of spots/)).toBeVisible();
	await expect(blocks.getByText(/pricing will be announced/)).toBeVisible();
	await expect(blocks.getByRole('link').or(blocks.getByRole('button'))).toHaveCount(0);
	expect(await blocks.textContent()).not.toMatch(/[$]\d/);
	const md = await (await request.get('/pricing.md')).text();
	expect(md).toContain('Founding Storage Blocks');
	expect(md).toContain('Prepaid capacity plans');
	expect(md.match(/[$]\d+(?:\.\d+)?/g)).toEqual(['$7.49']);
	const llms = await (await request.get('/llms.txt')).text();
	expect(llms).toContain('Founding Storage Blocks');
	expect(llms).not.toContain('Example prices');
	expect(llms).not.toMatch(/[$]\d/);
});

test('llms.txt and llms-full.txt are served and every llms.txt link resolves', async ({
	request
}) => {
	const llms = await request.get('/llms.txt');
	expect(llms.status()).toBe(200);
	expect(llms.headers()['content-type']).toContain('text/plain');
	const links = [...(await llms.text()).matchAll(/\]\((https:\/\/kofra\.app[^)]+)\)/g)].map(
		(m) => m[1]!
	);
	expect(links.length).toBe(PAGES.length);
	for (const link of links) {
		const r = await request.get(link.slice(ORIGIN.length));
		expect(r.status(), link).toBe(200);
		expect(r.headers()['content-type'], link).toContain('text/markdown');
	}
	expect(llms.headers()['x-robots-tag']).toBe('noindex');
	const full = await request.get('/llms-full.txt');
	expect(full.status()).toBe(200);
	expect(full.headers()['x-robots-tag']).toBe('noindex');
	const starts = (await full.text()).match(/^<!-- Kofra: https:\/\/kofra\.app/gm) ?? [];
	expect(starts.length).toBe(PAGES.length);
});

test('sitemap.xml lists every page and each one resolves', async ({ request }) => {
	const sitemap = await request.get('/sitemap.xml');
	expect(sitemap.status()).toBe(200);
	expect(sitemap.headers()['content-type']).toContain('xml');
	expect(sitemap.headers()['x-robots-tag']).toBe('noindex');
	const locs = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
	expect(locs.map((l) => l.slice(ORIGIN.length)).sort()).toEqual([...PAGES].sort());
	for (const loc of locs) expect((await request.get(loc.slice(ORIGIN.length))).status()).toBe(200);
});

test('the social image and logo exist at the advertised size', async ({ page, request }) => {
	for (const [path, w, h] of [
		['/og.png', 1200, 630],
		['/logo.png', 512, 512]
	] as const) {
		const r = await request.get(path);
		expect(r.status(), path).toBe(200);
		const png = await r.body();
		expect(png.readUInt32BE(16), path).toBe(w);
		expect(png.readUInt32BE(20), path).toBe(h);
	}
	await page.goto('/');
	await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
		'content',
		`${ORIGIN}/og.png`
	);
});
