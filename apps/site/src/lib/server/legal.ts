import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { env } from 'cloudflare:workers';
import { readLegalConfig } from '../../../../../packages/billing-policy/legal-config.js';
import { LEGAL_DOCUMENTS } from '#lib/pages/legal.js';
import { text } from '#lib/discovery.js';
import { prefersMarkdown } from '#lib/negotiate.js';
import {
	PAGES,
	legalPages,
	canonical,
	twinDocument,
	twinPath,
	type PageEntry
} from '#lib/registry.js';

export const legalConfig = () => readLegalConfig(env as unknown as Record<string, unknown>);

export function requireLegalConfig() {
	const config = legalConfig();
	if (!config) error(404, 'Not found');
	return config;
}

const paths = new Set(LEGAL_DOCUMENTS.map((document) => `/legal/${document.slug}`));

export const legalMarkdown: Handle = async ({ event, resolve }) => {
	const { request, url } = event;
	const direct = url.pathname.endsWith('.md');
	const path = direct ? url.pathname.slice(0, -3) : url.pathname;
	if (!paths.has(path) || (request.method !== 'GET' && request.method !== 'HEAD'))
		return resolve(event);

	const twin = twinPath(path);
	if (direct || prefersMarkdown(request.headers.get('accept'))) {
		const page = legalPages(legalConfig()).find((entry) => entry.path === path);
		if (!page)
			return new Response('Not found', {
				status: 404,
				headers: { 'cache-control': 'no-store', vary: 'Accept' }
			});
		return new Response(request.method === 'HEAD' ? null : twinDocument(page), {
			headers: {
				'content-type': 'text/markdown; charset=utf-8',
				'cache-control': 'no-store',
				'content-location': twin,
				link: `<${canonical(path)}>; rel="canonical"`,
				vary: 'Accept'
			}
		});
	}

	const response = await resolve(event);
	response.headers.set('cache-control', 'no-store');
	response.headers.append('vary', 'Accept');
	if (response.ok) response.headers.set('link', `<${twin}>; rel="alternate"; type="text/markdown"`);
	return response;
};

export function legalDiscovery(render: (pages: PageEntry[]) => string, contentType: string) {
	const response = text(render([...PAGES, ...legalPages(legalConfig())]), contentType);
	response.headers.set('cache-control', 'no-store');
	return response;
}
