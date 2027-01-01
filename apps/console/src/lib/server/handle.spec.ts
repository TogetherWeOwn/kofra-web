import type { RequestEvent } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';
import { mintAssertion } from './account/assertion.js';
import { readConfig } from './config.js';
import { makeHandle } from './handle.js';

function event(cookie?: string) {
	return {
		url: new URL('https://console.example/buckets'),
		cookies: { get: () => cookie },
		locals: {}
	} as unknown as RequestEvent;
}

describe('console request hook', () => {
	it('refuses every request unless the console is in demo mode', async () => {
		let resolved = false;
		const handle = makeHandle(() => readConfig({ CONSOLE_MODE: 'production' }));
		const res = await handle({
			event: event(),
			resolve: async () => {
				resolved = true;
				return new Response('workspace');
			}
		});
		expect(res.status).toBe(503);
		expect(resolved).toBe(false);
		expect(res.headers.get('x-robots-tag')).toBe('noindex');
	});

	it('serves demo mode through the SDK and saves only changed state', async () => {
		const handle = makeHandle(() => readConfig({ CONSOLE_MODE: 'demo' }));
		const read = await handle({
			event: event(),
			resolve: async (e) => {
				await e.locals.api.buckets.list();
				return new Response('ok');
			}
		});
		expect(read.status).toBe(200);
		expect(read.headers.get('set-cookie')).toBeNull();
		expect(read.headers.get('cache-control')).toBe('private, no-store');
		const write = await handle({
			event: event(),
			resolve: async (e) => {
				await e.locals.api.buckets.create({ body: { name: 'saved' } });
				return new Response('ok');
			}
		});
		expect(write.headers.get('set-cookie')).toMatch(
			/^__Host-kofra-demo=.+; HttpOnly; SameSite=Lax; Secure$/
		);
	});
});

it('refuses live-fake requests from a non-loopback hostname even for public paths', async () => {
	const handle = makeHandle(() => readConfig({ CONSOLE_DATA: 'live-fake' }));
	const res = await handle({
		event: { ...event(), url: new URL('https://localhost.example/sign-in') },
		resolve: async () => {
			throw new Error('The request should be refused before routing.');
		}
	});
	expect(res.status).toBe(503);
	expect(await res.text()).toBe('This console is not configured.');
	expect(res.headers.get('x-robots-tag')).toBe('noindex');
});

it('signs each live API call for the selected member workspace', async () => {
	const now = vi.spyOn(Date, 'now').mockReturnValue(1763546410_000);
	const key = Uint8Array.from({ length: 32 }, (_, i) => i);
	const ws = (id: string) => ({ id, name: id, role: 'member', state: 'active' }) as const;
	const headers: (string | null)[] = [];
	const me = {
		user: { id: 'usr_example' },
		session: { id: 'ses_example' },
		workspaces: [ws('ws_first'), ws('ws_selected')],
		csrf: 'csrf_test_0123456789',
		needs: null
	};
	const handle = makeHandle(() => ({
		...readConfig({ CONSOLE_MODE: 'demo' }),
		mode: 'live',
		account: {
			async fetch(req) {
				expect(req.headers.get('Kofra-Session')).toBe('test-session');
				expect(req.url).toBe('https://account.internal/account/v1/session/resolve');
				return Response.json(me);
			}
		},
		api: {
			async fetch(req) {
				headers.push(req.headers.get('authorization'));
				expect(req.url).toBe('https://api.kofra.app/v1/account');
				return Response.json({});
			}
		},
		assertionKey: key
	}));
	try {
		const request = new Request('https://console.example/');
		const status = await handle({
			event: {
				...event(),
				url: new URL(request.url),
				request,
				route: { id: '/(app)' },
				getClientAddress: () => '192.0.2.1',
				cookies: {
					get: (name: string) => (name === 'kofra_ws' ? 'ws_selected' : 'test-session')
				} as RequestEvent['cookies']
			},
			resolve: async ({ locals }) => {
				await locals.api.account.get();
				now.mockReturnValue(1763546411_000);
				await locals.api.account.get();
				return new Response('ok');
			}
		});
		expect(status.status).toBe(200);
		expect(headers).toEqual(
			await Promise.all(
				[1763546410, 1763546411].map(
					async (secs) =>
						`Bearer ${await mintAssertion(key, 'ws_selected', me.user.id, me.session.id, secs)}`
				)
			)
		);
	} finally {
		now.mockRestore();
	}
});

describe('live-fake stage gating', () => {
	const handle = makeHandle(() => readConfig({ CONSOLE_DATA: 'live-fake' }));
	const run = (path: string, init: RequestInit = {}) =>
		handle({
			event: {
				...event(),
				url: new URL(`http://localhost${path}`),
				request: new Request(`http://localhost${path}`, init),
				getClientAddress: () => '127.0.0.1',
				cookies: { get: () => undefined, set: () => {}, delete: () => {}, serialize: () => '' },
				route: {
					id: path.startsWith('/account')
						? '/(app)/account'
						: path.startsWith('/sign-in')
							? '/(auth)/sign-in'
							: null
				}
			},
			resolve: async () => new Response('page')
		} as never);

	it.each([
		['/account?/profile', '/sign-in?ended=1&next=%2Faccount'],
		['/account?disable=1&/profile=', '/sign-in?ended=1&next=%2Faccount%3Fdisable%3D1']
	])('sends a form posted to %s without a session to sign in, unanswered', async (path, to) => {
		const res = await run(path, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': '6' },
			body: 'name=x'
		});
		expect(res.status).toBe(303);
		expect(res.headers.get('location')).toBe(to);
	});

	it('answers a form sent by the page itself the way SvelteKit answers an action', async () => {
		const res = await run('/account?/profile', {
			method: 'POST',
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				'content-length': '6',
				'x-sveltekit-action': 'true'
			},
			body: 'name=x'
		});
		expect(await res.json()).toEqual({
			type: 'redirect',
			status: 303,
			location: '/sign-in?ended=1&next=%2Faccount'
		});
	});

	it('refuses anything but a form without a session', async () => {
		const res = await run('/account?/profile', {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'content-length': '2' },
			body: '{}'
		});
		expect(res.status).toBe(403);
	});

	it('refuses an oversized body on a sign-in route before parsing it', async () => {
		const res = await run('/sign-in', {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'content-length': String(65 * 1024) },
			body: '{}'
		});
		expect(res.status).toBe(413);
	});

	it('refuses a body without a declared length on an account route', async () => {
		const stream = new ReadableStream({
			start(c) {
				c.enqueue(new TextEncoder().encode('{}'));
				c.close();
			}
		});
		const res = await run('/sign-in', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: stream,
			duplex: 'half'
		} as RequestInit);
		expect(res.status).toBe(411);
	});

	it('lets a bodyless POST through to the CSRF and session checks', async () => {
		const res = await run('/account?/profile', { method: 'POST' });
		expect(res.status).toBe(403);
	});

	it('serves the fake mail endpoint only in live-fake, and only for GET', async () => {
		const res = await run('/__fake/last-token?email=x', { method: 'POST' });
		expect(res.status).toBe(404);
		const account = vi.fn(async () => Response.json({ token: 'leaked' }));
		const live = makeHandle(() =>
			readConfig({
				CONSOLE_DATA: 'live',
				ASSERTION_KEY: '0a'.repeat(32),
				ACCOUNT: { fetch: account },
				API: { fetch: account }
			})
		);
		const url = new URL('https://console.example/__fake/last-token?email=x');
		const get = await live({
			event: { ...event(), url, request: new Request(url), route: { id: null } },
			resolve: async () => new Response('page')
		} as never);
		expect(get.status).toBe(404);
		expect(account).not.toHaveBeenCalled();
	});
});

it('checks session CSRF on public form posts when signed in', async () => {
	const csrf = 'csrf_test_0123456789';
	const handle = makeHandle(() => ({
		...readConfig({ CONSOLE_DATA: 'live-fake' }),
		account: {
			fetch: async () => Response.json({ csrf, needs: null, workspaces: [] })
		}
	}));
	const url = new URL('http://localhost/verify?/confirm');
	const resolve = vi.fn(async () => new Response('page'));
	const run = (body: string, cookie?: string) =>
		handle({
			event: {
				...event(cookie),
				url,
				request: new Request(url, {
					method: 'POST',
					headers: {
						'content-type': 'application/x-www-form-urlencoded',
						'content-length': String(body.length)
					},
					body
				}),
				getClientAddress: () => '127.0.0.1',
				route: { id: '/(auth)/verify' }
			},
			resolve
		});

	const missing = await run('token=test', 'test-session');
	expect(missing.status).toBe(403);
	expect(await missing.text()).toBe('This request was refused.');
	const older = await run('token=test&_csrf=csrf_of_an_older_session', 'test-session');
	expect(older.status).toBe(403);
	expect(await older.json()).toEqual({
		message: 'You signed in again after this page was opened, so nothing was changed.',
		hint: 'Reload the page and try again.'
	});
	expect(resolve).not.toHaveBeenCalled();
	expect((await run(`token=test&_csrf=${csrf}`, 'test-session')).status).toBe(200);
	expect((await run('token=test')).status).toBe(200);
});

it('refuses requests when the legacy mode disagrees with the selected data mode', async () => {
	const handle = makeHandle(() => readConfig({ CONSOLE_DATA: 'live-fake', CONSOLE_MODE: 'demo' }));
	const resolve = vi.fn(async () => new Response('page'));
	expect((await handle({ event: event(), resolve })).status).toBe(503);
	expect(resolve).not.toHaveBeenCalled();
});

describe('self-serve /start gate', () => {
	const key = Uint8Array.from({ length: 32 }, (_, i) => i);
	const account = vi.fn(async () => Response.json({}));
	const handleWith = (on: boolean) =>
		makeHandle(() => ({
			...readConfig({ CONSOLE_MODE: 'demo' }),
			mode: 'live',
			account: { fetch: account },
			api: { fetch: async () => Response.json({}) },
			assertionKey: key,
			selfServe: { on, turnstileSiteKey: null, webdavEndpoint: null }
		}));
	const run = (on: boolean, path: string) =>
		handleWith(on)({
			event: {
				...event(),
				url: new URL(`https://console.example${path}`),
				request: new Request(`https://console.example${path}`),
				getClientAddress: () => '192.0.2.1',
				cookies: { get: () => undefined, set: () => {}, delete: () => {}, serialize: () => '' },
				route: { id: path === '/start' ? '/(app)/start' : '/(app)/start/first-put' }
			},
			resolve: async () => new Response('page')
		} as never);

	it.each(['/start', '/start/first-put'])(
		'answers 404 on %s while self-serve is off',
		async (path) => {
			const res = await run(false, path);
			expect(res.status).toBe(404);
			expect(res.headers.get('location')).toBeNull();
			expect(account).not.toHaveBeenCalled();
		}
	);

	it('answers the first-upload check with JSON 401 when signed out, not a redirect', async () => {
		const res = await run(true, '/start/first-put');
		expect(res.status).toBe(401);
		expect(res.headers.get('location')).toBeNull();
		expect(await res.json()).toEqual({ stored: false, signed_in: false });
	});

	it('sends a signed-out visitor of /start to sign in', async () => {
		const res = await run(true, '/start');
		expect(res.status).toBe(303);
		expect(res.headers.get('location')).toBe('/sign-in?next=%2Fstart');
	});

	it.each([
		['/buckets?/create&create', '/(app)/buckets', '/sign-in?ended=1&next=%2Fbuckets%3Fcreate'],
		[
			'/account?/totpDisable&disable=1',
			'/(app)/account',
			'/sign-in?ended=1&next=%2Faccount%3Fdisable%3D1'
		]
	])(
		'keeps the query that opens the form when %s is posted after sign-out',
		async (path, routeId, expected) => {
			const handle = makeHandle(() => ({
				...readConfig({ CONSOLE_MODE: 'demo' }),
				mode: 'live',
				account: { fetch: account }
			}));
			const url = new URL(`https://console.example${path}`);
			const res = await handle({
				event: {
					...event(),
					url,
					request: new Request(url, {
						method: 'POST',
						headers: {
							'content-type': 'application/x-www-form-urlencoded',
							'content-length': '0'
						},
						body: ''
					}),
					getClientAddress: () => '192.0.2.1',
					cookies: { get: () => undefined, set: () => {}, delete: () => {}, serialize: () => '' },
					route: { id: routeId }
				},
				resolve: async () => new Response('page')
			} as never);
			expect(res.status).toBe(303);
			expect(res.headers.get('location')).toBe(expected);
		}
	);
});

it('lets only the open sign-up page load the Turnstile challenge', async () => {
	const handle = makeHandle(() => ({
		...readConfig({ CONSOLE_MODE: 'demo' }),
		mode: 'live',
		assertionKey: new Uint8Array(32),
		account: { fetch: async () => Response.json({}) },
		selfServe: { on: true, turnstileSiteKey: 'synthetic-site-key', webdavEndpoint: null }
	}));
	const csp = async (path: string) => {
		const url = new URL(`https://console.example${path}`);
		const res = await handle({
			event: {
				...event(),
				url,
				request: new Request(url),
				getClientAddress: () => '192.0.2.1',
				route: { id: `/(auth)${path}` }
			},
			resolve: async () =>
				new Response('page', { headers: { 'content-security-policy': "script-src 'self'" } })
		} as never);
		return res.headers.get('content-security-policy');
	};
	expect(await csp('/signup')).toContain('https://challenges.cloudflare.com');
	expect(await csp('/sign-in')).toBe("script-src 'self'");
	expect(await csp('/reset')).toBe("script-src 'self'");
});

it('sends the /sign-up spelling to the sign-up page with its invite', async () => {
	const handle = makeHandle(() => ({ ...readConfig({ CONSOLE_MODE: 'demo' }), mode: 'live' }));
	for (const path of ['/sign-up', '/sign-up/']) {
		const res = await handle({
			event: { ...event(), url: new URL(`https://console.example${path}?invite=abc_-1`) },
			resolve: async () => {
				throw new Error('The redirect needs no route.');
			}
		});
		expect(res.status).toBe(308);
		expect(res.headers.get('location')).toBe('/signup?invite=abc_-1');
		expect(res.headers.get('x-robots-tag')).toBe('noindex');
	}
});
