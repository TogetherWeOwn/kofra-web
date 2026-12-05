import { readFileSync } from 'node:fs';
import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import {
	observeSiteRequest,
	privateAssets,
	requestId,
	withRequestId
} from '../../../../packages/worker-observability/request.js';
import { handleError } from '../hooks.server';
import { catchAllHeaders, headersHook, siteHeaderList } from './headers';
import {
	TURNSTILE_ORIGIN,
	WAITLIST_FORM_PAGES,
	loadsTurnstile,
	withTurnstile,
	withTurnstileRules
} from './turnstile-csp';

const file = readFileSync(new URL('../../_headers', import.meta.url), 'utf8');
const event = {} as RequestEvent;

describe('_headers', () => {
	it('keeps every page out of search indexes and sets a strict CSP', () => {
		const h = new Map(catchAllHeaders(file));
		expect(h.get('X-Robots-Tag')).toBe('noindex');
		const csp = h.get('Content-Security-Policy') ?? '';
		expect(csp).toContain("default-src 'self'");
		expect(csp).toContain("script-src 'self';");
		expect(csp).toContain("style-src 'self';");
		expect(csp).toContain("frame-ancestors 'none'");
		expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
		expect(h.get('X-Content-Type-Options')).toBe('nosniff');
	});

	it('reads only the catch-all rule and rejects lines it cannot apply', () => {
		const text = '# c\n/docs/*\n  A: 1\n/*\n  B: 2\n  C: x: y\n';
		expect(catchAllHeaders(text)).toEqual([
			['B', '2'],
			['C', 'x: y']
		]);
		expect(() => catchAllHeaders('/*\n  ! B\n')).toThrow(/detach/);
		expect(() => catchAllHeaders('/*\n  nonsense\n')).toThrow(/not a header/);
	});
});

describe('siteHeaderList', () => {
	const robots = (list: [string, string][]) =>
		list.filter(([n]) => n.toLowerCase() === 'x-robots-tag').map(([, v]) => v);

	it('keeps noindex on Worker-rendered responses until the site is indexable', () => {
		expect(robots(siteHeaderList(false))).toEqual(['noindex']);
	});

	it('drops only X-Robots-Tag in the indexable build', () => {
		const staging = siteHeaderList(false);
		const live = siteHeaderList(true);
		expect(robots(live)).toEqual([]);
		expect(live).toHaveLength(staging.length - 1);
	});
});

describe('siteHeaders hook', () => {
	it('omits the confirmation URL from same-origin Referer headers', async () => {
		const response = await headersHook(false)({
			event: { ...event, route: { id: '/early-access/confirm' } },
			resolve: async () => new Response('ok')
		});
		expect(response.headers.get('Referrer-Policy')).toBe('strict-origin');
	});

	it('adds the headers to rendered responses and overrides weaker ones', async () => {
		const response = await headersHook(false)({
			event,
			resolve: async () => new Response('ok', { headers: { 'X-Robots-Tag': 'all' } })
		});
		expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
		expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
		expect(await response.text()).toBe('ok');
	});

	it('leaves the CSP out in development, where styles are inlined', async () => {
		const response = await headersHook(true)({
			event,
			resolve: async () => new Response('ok')
		});
		expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
		expect(response.headers.get('Content-Security-Policy')).toBeNull();
	});
});

it('records the final status without secrets from the request URL or Referer', async () => {
	const request = new Request('https://example.test/early-access/confirm?token=synthetic-invite', {
		headers: {
			referer: 'https://storage.example.test/object?X-Amz-Signature=synthetic-signature',
			'cf-ray': '0123456789abcdef-AMS'
		}
	});
	const writeDataPoint = vi.fn();
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	try {
		const response = new Response('Not found', { status: 404 });
		const routes = new Set(['/early-access/confirm']);
		const answer = await observeSiteRequest(
			request,
			{ writeDataPoint },
			routes,
			{},
			() => response
		);
		expect(answer.headers.get('Kofra-Request-Id')).toBe('0123456789abcdef-AMS');
		expect(response.bodyUsed).toBe(false);
		expect(log).toHaveBeenCalledExactlyOnceWith({
			msg: 'request',
			cfRay: '0123456789abcdef',
			requestId: '0123456789abcdef-AMS',
			route: '/early-access/confirm',
			status: 404,
			durationMs: expect.any(Number)
		});
		expect(writeDataPoint).toHaveBeenCalledExactlyOnceWith({
			blobs: ['/early-access/confirm'],
			doubles: [404]
		});
	} finally {
		log.mockRestore();
	}
});

it('uses an opaque upstream ID and preserves the immutable redirect', async () => {
	const id = 'db411438-826e-4e98-b6a9-84d266972c06';
	const request = new Request('https://example.test/', {
		headers: { 'x-request-id': id }
	});
	const redirected = await withRequestId(request, {}, '/', () =>
		Response.redirect('https://example.test/next', 308)
	);
	expect(redirected.status).toBe(308);
	expect(redirected.headers.get('location')).toBe('https://example.test/next');
	expect(redirected.headers.get('Kofra-Request-Id')).toBe(id);
});

it('replaces arbitrary ID and span inputs before forwarding the request', async () => {
	const request = new Request('https://example.test/synthetic-path?token=synthetic-token', {
		method: 'SYNTHETIC',
		headers: { 'x-request-id': 'synthetic-private-value' }
	});
	const setAttributes = vi.fn();
	const answer = await withRequestId(
		request,
		{ tracing: { getActiveSpan: () => ({ setAttributes }) } },
		'unmatched',
		(forwarded) => new Response(requestId(forwarded))
	);
	const id = await answer.text();
	expect(id).toMatch(/^[a-f0-9-]{36}$/);
	expect(answer.headers.get('Kofra-Request-Id')).toBe(id);
	expect(setAttributes).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({
			'kofra.request_id': id,
			'http.request.method': 'OTHER',
			'http.route': 'unmatched',
			'url.path': '/redacted',
			'url.query': ''
		})
	);
	expect(JSON.stringify(setAttributes.mock.calls)).not.toContain('synthetic');
});

it('counts a thrown site request as a sanitized 500 without logging the unknown path', async () => {
	const request = new Request('https://example.test/synthetic-invite');
	const writeDataPoint = vi.fn();
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	try {
		const answer = await observeSiteRequest(request, { writeDataPoint }, new Set(['/']), {}, () => {
			throw new Error('https://storage.example.test/object?X-Amz-Signature=synthetic-signature');
		});
		expect(answer.status).toBe(500);
		expect(await answer.text()).toBe('Internal error');
		expect(answer.headers.get('Kofra-Request-Id')).toMatch(/^[a-f0-9-]{36}$/);
		expect(log).toHaveBeenCalledExactlyOnceWith({
			msg: 'request',
			cfRay: null,
			requestId: answer.headers.get('Kofra-Request-Id'),
			route: 'unmatched',
			status: 500,
			durationMs: expect.any(Number)
		});
		expect(writeDataPoint).toHaveBeenCalledExactlyOnceWith({
			blobs: ['unmatched'],
			doubles: [500]
		});
	} finally {
		log.mockRestore();
	}
});

it('logs the route and status when the request and its error carry synthetic credentials', () => {
	const url = new URL('https://example.test/early-access/confirm?token=synthetic-invite');
	const presigned =
		'https://storage.example.test/object?X-Amz-Credential=synthetic-key&X-Amz-Signature=synthetic-signature';
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		handleError({
			kind: 'unknown',
			event: { ...event, url, request: new Request(url), route: { id: '/early-access/confirm' } },
			error: new Error(`Request ${url.href} failed while handling ${presigned}`)
		});
		expect(log).toHaveBeenCalledExactlyOnceWith({
			event: 'request_failed',
			requestId: expect.any(String),
			route: '/early-access/confirm',
			status: 500
		});
	} finally {
		log.mockRestore();
	}
});

describe('Turnstile policy for the waitlist form page', () => {
	const strict = new Map(catchAllHeaders(file)).get('Content-Security-Policy')!;

	it('adds Turnstile to script-src and frame-src and changes nothing else', () => {
		const csp = withTurnstile(strict);
		expect(csp).toContain(`script-src 'self' ${TURNSTILE_ORIGIN};`);
		expect(csp).toContain(`frame-src ${TURNSTILE_ORIGIN};`);
		expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
		expect(csp.split(TURNSTILE_ORIGIN)).toHaveLength(3);
		const rest = (s: string) =>
			s
				.split('; ')
				.filter((d) => !/^(script|frame)-src /.test(d))
				.join('; ');
		expect(rest(csp)).toBe(rest(strict));
		expect(() => withTurnstile("default-src 'self'")).toThrow(/script-src/);
		expect(() => withTurnstile(`${strict}; frame-src 'none'`)).toThrow(/frame-src/);
	});

	it('gives only the form page the wider policy, after the site-wide rule', () => {
		const out = withTurnstileRules(file, WAITLIST_FORM_PAGES);
		expect(out.startsWith(file.trimEnd())).toBe(true);
		// The site-wide rule is untouched, so every other page keeps the strict policy.
		expect(new Map(catchAllHeaders(out)).get('Content-Security-Policy')).toBe(strict);
		const added = out.slice(file.trimEnd().length);
		expect(added.match(/^\S.*$/gm)).toEqual([expect.stringMatching(/^# /), ...WAITLIST_FORM_PAGES]);
		expect(added).toContain(
			`/early-access\n  ! Content-Security-Policy\n  Content-Security-Policy: ${withTurnstile(strict)}\n`
		);
		expect(WAITLIST_FORM_PAGES).toEqual(['/early-access']);
	});

	it('refuses a _headers file it does not understand', () => {
		expect(() => withTurnstileRules('/*\n  X-A: 1\n', ['/early-access'])).toThrow(/exactly one/);
		expect(() =>
			withTurnstileRules(`${file}\n/docs\n  Content-Security-Policy: default-src *\n`, ['/x'])
		).toThrow(/unexpected/);
	});

	it('recognises the Turnstile script in built HTML', () => {
		const tag = `<script src="${TURNSTILE_ORIGIN}/turnstile/v0/api.js" async defer><` + '/script>';
		expect(loadsTurnstile(`<head>${tag}</head>`)).toBe(true);
		expect(loadsTurnstile('<head><script src="/_app/immutable/assets/theme.js"></head>')).toBe(
			false
		);
	});
});

it('forwards only built paths and asset validators to the traced binding', async () => {
	const fetch = vi.fn<(request: Request) => Promise<Response>>(
		async () => new Response(null, { status: 304 })
	);
	const asset = privateAssets({ fetch }, new Set(['/docs.html']));
	const answer = await asset.fetch(
		new Request('https://example.test/docs?token=synthetic', {
			method: 'HEAD',
			headers: {
				accept: 'synthetic',
				'user-agent': 'synthetic',
				authorization: 'Bearer synthetic',
				'if-none-match': '"fixture"',
				range: 'bytes=0-9'
			}
		})
	);
	const forwarded = fetch.mock.calls[0]?.[0];
	expect(answer.status).toBe(304);
	expect(forwarded?.method).toBe('HEAD');
	expect(forwarded?.url).toBe('https://example.test/docs');
	expect(Object.fromEntries(forwarded?.headers ?? [])).toEqual({
		'if-none-match': '"fixture"',
		range: 'bytes=0-9'
	});
	expect((await asset.fetch(new Request('https://example.test/_app/synthetic'))).status).toBe(404);
	expect(fetch).toHaveBeenCalledOnce();
});
