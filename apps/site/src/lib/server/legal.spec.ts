import { describe, expect, it, vi } from 'vitest';
import type { Handle } from '@sveltejs/kit/hooks';
import { llmsFullTxt, llmsTxt, sitemapXml } from '#lib/discovery.js';
import { legalDiscovery, legalMarkdown } from '#lib/server/legal.js';

vi.mock('#lib/server/legal-env.js', () => ({ legalConfig: () => null }));

describe('legal responses without publication settings', () => {
	it('returns 404 for the terms and DPA at each direct and negotiated Markdown URL', async () => {
		for (const slug of ['terms', 'dpa']) {
			for (const extension of ['', '.md']) {
				const url = new URL(`https://kofra.app/legal/${slug}${extension}`);
				const request = new Request(url, { headers: { accept: 'text/markdown' } });
				const response = await legalMarkdown({
					event: { request, url } as Parameters<Handle>[0]['event'],
					resolve: () => {
						throw new Error('Legal Markdown must be withheld before routing');
					}
				});
				expect(response.status).toBe(404);
				expect(response.headers.get('cache-control')).toBe('no-store');
			}
		}
	});

	it('serves the website privacy notice at both Markdown URLs', async () => {
		for (const extension of ['', '.md']) {
			const url = new URL(`https://kofra.app/legal/privacy${extension}`);
			const request = new Request(url, { headers: { accept: 'text/markdown' } });
			const response = await legalMarkdown({
				event: { request, url } as Parameters<Handle>[0]['event'],
				resolve: () => {
					throw new Error('Legal Markdown must be served before routing');
				}
			});
			expect(response.status).toBe(200);
			expect(response.headers.get('cache-control')).toBe('no-store');
			const markdown = await response.text();
			expect(markdown).toContain('# Kofra website privacy notice');
			expect(markdown).toContain('Cloudflare Web Analytics');
			expect(markdown).toContain('full measurements for 7 days');
			expect(markdown).toContain('typically about 10%');
			expect(markdown).toContain('name of the bucket you are viewing');
			expect(markdown).toContain('You can object at any time');
			expect(markdown).not.toContain('Your files');
		}
	});

	it('lists only the website privacy notice among legal pages in discovery', async () => {
		for (const render of [sitemapXml, llmsTxt, llmsFullTxt]) {
			const body = await legalDiscovery(render, 'text/plain').text();
			expect(body).toContain('/legal/privacy');
			expect(body).not.toContain('/legal/terms');
			expect(body).not.toContain('/legal/dpa');
		}
	});
});
