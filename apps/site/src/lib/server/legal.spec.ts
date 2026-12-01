import { describe, expect, it, vi } from 'vitest';
import type { Handle } from '@sveltejs/kit/hooks';
import { llmsFullTxt, llmsTxt, sitemapXml } from '#lib/discovery.js';
import { legalDiscovery, legalMarkdown } from '#lib/server/legal.js';

vi.mock('#lib/server/legal-env.js', () => ({ legalConfig: () => null }));

describe('unpublished legal responses', () => {
	it('returns 404 for each direct and negotiated Markdown URL', async () => {
		for (const slug of ['terms', 'privacy', 'dpa']) {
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

	it('omits unpublished legal pages from the request-time discovery responses', async () => {
		for (const render of [sitemapXml, llmsTxt, llmsFullTxt]) {
			expect(await legalDiscovery(render, 'text/plain').text()).not.toContain('/legal/');
		}
	});
});
