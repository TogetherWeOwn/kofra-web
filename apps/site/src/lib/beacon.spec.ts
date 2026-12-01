import { afterEach, expect, it, vi } from 'vitest';
import {
	BEACON_SCRIPT,
	beaconTag,
	withWebAnalytics
} from '../../../../packages/web-analytics/beacon.js';

const token = '0'.repeat(32);

afterEach(() => vi.unstubAllGlobals());

it('adds the beacon and its restricted browser policy to HTML', () => {
	const append = vi.fn();
	vi.stubGlobal(
		'HTMLRewriter',
		class {
			on(selector: string, handler: { element: (head: { append: typeof append }) => void }) {
				expect(selector).toBe('head');
				handler.element({ append });
				return this;
			}
			transform(response: Response) {
				return response;
			}
		}
	);
	const response = withWebAnalytics(
		new Response('<head></head>', {
			status: 404,
			headers: {
				'content-type': 'text/html; charset=utf-8',
				'content-security-policy':
					"default-src 'self'; script-src 'self' 'nonce-test'; connect-src 'self'",
				etag: '"original"'
			}
		}),
		token
	);

	expect(append).toHaveBeenCalledExactlyOnceWith(beaconTag(token), { html: true });
	expect(response.status).toBe(404);
	expect(response.headers.get('content-security-policy')).toBe(
		`default-src 'self'; script-src 'self' 'nonce-test' ${BEACON_SCRIPT}; connect-src 'self' https://cloudflareinsights.com`
	);
	expect(response.headers.get('referrer-policy')).toBe('strict-origin');
	expect(response.headers.has('etag')).toBe(false);
});

it('leaves non-HTML and unconfigured responses alone', () => {
	const markdown = new Response('# Page', { headers: { 'content-type': 'text/markdown' } });
	const html = new Response('<head></head>', { headers: { 'content-type': 'text/html' } });
	expect(withWebAnalytics(markdown, token)).toBe(markdown);
	expect(withWebAnalytics(html, 'invalid')).toBe(html);
});
