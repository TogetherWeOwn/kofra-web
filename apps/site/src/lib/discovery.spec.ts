import { describe, expect, it } from 'vitest';
import { PAGES as E2E_PAGES, WAITLIST_RESULT_PAGES } from '../../e2e/pages';
import { llmsFullTxt, llmsTxt, robotsTxt, sitemapXml } from './discovery';
import { readFileSync } from 'node:fs';
import { graphFor, serialise } from './jsonld';
import fixture from '../../e2e/legal-config.json';
import { readLegalConfig } from '../../../../packages/billing-policy/legal-config';
import { twinFor } from './negotiate';
import { PAGES, legalPages, pageFor, twinDocument } from './registry';
import { checkJsonLd } from './schema-check';
import { SITE } from './site';

const pages = [...PAGES, ...legalPages(readLegalConfig(fixture))];
const ABSOLUTE = /^(?:https:\/\/|mailto:[^\s@]+@[^\s@]+$)/u;

describe('page registry', () => {
	it('lists exactly the pages the e2e suite checks', () => {
		expect(pages.map((p) => p.path).sort()).toEqual([...E2E_PAGES].sort());
	});

	it('gives every page a unique title and a useful description', () => {
		expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
		for (const p of pages) {
			expect(p.description.length, p.path).toBeGreaterThanOrEqual(50);
			expect(p.description.length, p.path).toBeLessThanOrEqual(170);
		}
	});

	it('finds pages with or without a trailing slash', () => {
		expect(pageFor('/docs/')?.path).toBe('/docs');
		expect(pageFor('/')?.path).toBe('/');
		expect(pageFor('/nope')).toBeUndefined();
	});

	it('lists every page route for the e2e and axe checks', () => {
		const checked = [...E2E_PAGES, ...WAITLIST_RESULT_PAGES];
		const routes = Object.keys(import.meta.glob('/src/routes/**/+page.svelte')).map(
			(f) => f.slice('/src/routes'.length, -'/+page.svelte'.length) || '/'
		);
		const unchecked = routes.filter((route) => {
			const pattern = new RegExp(`^${route.replace(/\[[^\]]+\]/g, '[^/]+')}$`);
			return !checked.some((path) => pattern.test(path));
		});
		expect(unchecked.toSorted()).toEqual(['/early-access/confirm', '/status']);
	});
});

describe('Markdown twins', () => {
	it.each(pages)('$path: a complete document with absolute links', (p) => {
		const md = twinDocument(p);
		expect(md).toMatch(/^<!-- Kofra: https:\/\/kofra\.app\S* /);
		expect(md).toMatch(/\n# \S/);
		expect(md).not.toMatch(/undefined|\[object |NaN/);
		for (const [, href] of md.matchAll(/\]\(([^)]+)\)/g)) expect(href, p.path).toMatch(ABSOLUTE);
	});
});

describe('twins carry what the page shows', () => {
	it('the privacy twin carries the Cloudflare hosting retention notice', () => {
		const privacy = twinDocument(pages.find((page) => page.path === '/legal/privacy')!);
		expect(privacy).toContain(
			'Our hosting provider, Cloudflare, processes your IP address and request details to deliver pages, protect the service and find and fix errors. These logs, which can include a request reference code, are kept for up to 7 days.'
		);
		expect(privacy).not.toContain('[HOSTING PROVIDER AND LOG RETENTION]');
	});

	it('the entry Worker uses the canonical origin', () => {
		const postbuild = readFileSync(new URL('../../scripts/postbuild.mjs', import.meta.url), 'utf8');
		expect(postbuild).toContain(`'${SITE.origin}'`);
	});
});

describe('structured data', () => {
	it.each(pages)('$path: valid schema.org JSON-LD', (p) => {
		expect(checkJsonLd(graphFor(p))).toEqual([]);
	});

	it('withholds price offers and seller details while the catalog is pending', () => {
		for (const path of ['/pricing', '/calculator']) {
			const graph = JSON.stringify(graphFor(pageFor(path)!));
			expect(graph).not.toMatch(/"Product"|"Offer"|"price"/);
			expect(graph).not.toMatch(/\[(?:COMPANY|SELLER|SUPPORT) [A-Z ]+\]/);
		}
	});

	it('rejects typos, unknown types, dangling references and placeholders', () => {
		const ok = {
			'@context': 'https://schema.org',
			'@graph': [{ '@type': 'WebSite', name: 'K', url: 'u' }]
		};
		expect(checkJsonLd(ok)).toEqual([]);
		const bad = (node: object) =>
			checkJsonLd({ '@context': 'https://schema.org', '@graph': [node] });
		expect(bad({ '@type': 'WebSite', name: 'K', url: 'u', publsher: 'x' })).toEqual([
			'@graph[0]: WebSite has no property publsher'
		]);
		expect(bad({ '@type': 'SoftwareThing', name: 'K' })[0]).toMatch(/unknown or unsupported type/);
		expect(bad({ '@type': 'WebSite', name: 'K', url: 'u', publisher: { '@id': '#x' } })[0]).toMatch(
			/undefined node/
		);
		expect(bad({ '@type': 'Organization', name: '[COMPANY LEGAL NAME]', url: 'u' })).toContain(
			'contains a [PLACEHOLDER] marker'
		);
		expect(bad({ '@type': 'Organization', name: 'K', url: 'u', legalName: 'TBD' })).toContain(
			'contains a [PLACEHOLDER] marker'
		);
	});

	it('escapes "<" so page text cannot close the JSON-LD script element', () => {
		const graph = { name: '</script><script>alert(1)</script>' };
		const json = serialise(graph);
		expect(json).not.toContain('<');
		expect(JSON.parse(json)).toEqual(graph);
	});
});

describe('discovery files', () => {
	it('llms.txt links every page twin, absolutely, in the llmstxt.org shape', () => {
		const txt = llmsTxt(pages);
		expect(txt.startsWith('# Kofra\n\n> ')).toBe(true);
		const links = [...txt.matchAll(/\]\((https:\/\/kofra\.app[^)]+)\)/g)].map((m) => m[1]);
		expect(links.sort()).toEqual(pages.map((p) => `${SITE.origin}${twinFor(p.path)}`).sort());
		expect(txt).toContain('Endpoint: https://s3.kofra.io');
	});

	it('llms.txt and llms-full.txt use only absolute links, like the twins', () => {
		for (const txt of [llmsTxt(pages), llmsFullTxt(pages)])
			for (const [, href] of txt.matchAll(/\]\(([^)]+)\)/g)) expect(href).toMatch(ABSOLUTE);
	});

	it('llms-full.txt holds every page', () => {
		const full = llmsFullTxt(pages);
		for (const p of pages)
			expect(full).toContain(`${SITE.origin}${p.path === '/' ? '/' : p.path} (Markdown`);
	});

	it('sitemap lists every canonical URL with a lastmod', () => {
		const xml = sitemapXml(pages);
		expect(xml.match(/<url>/g)?.length).toBe(pages.length);
		expect(xml).toContain(
			'<loc>https://kofra.app/docs/s3-compatibility</loc><lastmod>2026-11-21</lastmod>'
		);
	});

	it('robots.txt blocks everything until launch and welcomes AI crawlers after it', () => {
		expect(robotsTxt(false)).toBe('User-agent: *\nDisallow: /\n');
		const prod = robotsTxt(true);
		expect(prod).not.toContain('Disallow');
		for (const ua of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
			expect(prod).toContain(`User-agent: ${ua}`);
		}
		expect(prod).toContain('Sitemap: https://kofra.app/sitemap.xml');
	});
});
