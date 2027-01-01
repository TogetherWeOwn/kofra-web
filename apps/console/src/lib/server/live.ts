import { Kofra } from '@kofra/api';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { AccountClient, AccountProblem } from './account/client.js';
import { mintAssertion } from './account/assertion.js';
import { checkCsrf } from './account/csrf.js';
import {
	clearSession,
	loopback,
	nextPath,
	SESSION_COOKIE,
	twoFactorDestination
} from './account/session.js';
import type { ConsoleConfig } from './config.js';
import { demoCookieName, demoSetCookie, openDemo } from './demo.js';
import { demoFiles } from './files.js';
import { applyHeaders } from './headers.js';
import { LiveFiles } from './live-files.js';
import { bucketSubmission } from './self-serve.js';
import { sdkErrorResponse } from './support-reference.js';
import { tokenKey } from './tokens.js';
import { withTurnstile } from './turnstile-csp.js';
import { DEMO_WORKSPACE, liveWorkspace } from './workspace.js';

const publicPages = new Set(['/sign-in', '/signup', '/verify', '/reset', '/reset/new']);
const publicPasskey = new Set(['/sign-in/passkey/begin', '/sign-in/passkey/finish']);
const stagePages = {
	second_step: [
		'/two-factor',
		'/two-factor/passkey/begin',
		'/two-factor/passkey/finish',
		'/sign-out'
	],
	verify_email: ['/verify', '/sign-out'],
	workspace: [
		'/welcome',
		'/verify',
		'/account',
		'/account/passkey/begin',
		'/account/passkey/finish',
		'/sign-out'
	]
};

export const MAX_ACCOUNT_BODY = 64 * 1024;
const accountPrefixes = [
	'/sign-in',
	'/sign-out',
	'/signup',
	'/verify',
	'/reset',
	'/two-factor',
	'/confirm-identity',
	'/welcome',
	'/account',
	'/tokens'
];
const accountRoute = (path: string) =>
	accountPrefixes.some((p) => path === p || path.startsWith(`${p}/`));

/** The query of the page a form was on: SvelteKit names the action in it, as `?/name`. */
const withoutAction = (url: URL) => {
	const parts = [...url.searchParams]
		.filter(([name]) => name[0] !== '/')
		.map(([name, value]) =>
			value === ''
				? new URLSearchParams([[name, '']]).toString().slice(0, -1)
				: new URLSearchParams([[name, value]]).toString()
		);
	return parts.length ? `?${parts.join('&')}` : '';
};

type Resolve = Parameters<Handle>[0]['resolve'];

export async function handleLive(
	cfg: ConsoleConfig,
	event: RequestEvent,
	resolve: Resolve
): Promise<Response> {
	const { url, locals, cookies } = event;
	const pathname = url.pathname.replace(/\/$/, '') || '/';
	const routePath = event.route?.id?.replace(/^\/\((?:app|auth)\)/, '');
	const path = routePath && !routePath.includes('[') ? routePath : pathname;
	const passkey = /\/passkey\/(?:begin|finish)$/.test(path);
	const accountPage = path === '/account' || path.startsWith('/account/passkey/');
	const publicRoute = publicPages.has(path) || publicPasskey.has(path);
	let expiredCookie: string | undefined;
	const sensitive =
		event.route?.id?.startsWith('/(auth)') ||
		accountPage ||
		path === '/tokens/new' ||
		((path === '/billing' || path === '/billing/terms') && cfg.liveBilling) ||
		path === '/__fake/last-token';
	const finish = (response: Response, resolved = false) => {
		// Redirects and service binding responses may have immutable headers.
		const out = new Response(response.body, response);
		if (sensitive) out.headers.set('cache-control', 'no-store');
		if (expiredCookie && !resolved) out.headers.append('set-cookie', expiredCookie);
		applyHeaders(out);
		if (event.route?.id?.startsWith('/(auth)')) out.headers.set('referrer-policy', 'strict-origin');
		const csp = out.headers.get('content-security-policy');
		if (path === '/signup' && csp && locals.selfServe?.on && locals.selfServe.turnstileSiteKey)
			out.headers.set('content-security-policy', withTurnstile(csp));
		return out;
	};
	const unavailable = () =>
		finish(
			new Response('This console is not configured.', {
				status: 503,
				headers: { 'content-type': 'text/plain' }
			})
		);
	if (cfg.mode === 'live-fake' && !loopback(url)) return unavailable();
	// WebAuthn refuses IP addresses as RP IDs: the fake serves passkeys on localhost only.
	if (cfg.mode === 'live-fake' && url.hostname !== 'localhost') {
		const to = new URL(url);
		to.hostname = 'localhost';
		return finish(new Response(null, { status: 307, headers: { location: to.href } }));
	}
	if (pathname === '/sign-up')
		return finish(
			new Response(null, {
				status: 308,
				headers: { location: `/signup${url.search}`, 'cache-control': 'no-store' }
			})
		);

	locals.mode = cfg.mode;
	locals.billing = cfg.billing;
	locals.selfServe = cfg.mode === 'live' ? cfg.selfServe : undefined;
	locals.account = null;
	locals.me = null;
	locals.member = null;
	locals.countsComplete = async () => true;

	if ((path === '/start' || path === '/start/first-put') && !locals.selfServe?.on)
		return finish(
			new Response('Not found.', { status: 404, headers: { 'content-type': 'text/plain' } })
		);
	// Capture submission order before the session lookup can delay this request.
	if (path === '/start' && event.request.method === 'POST' && url.searchParams.has('/provision'))
		locals.bucketSubmission = bucketSubmission();

	{
		if (path === '/__fake/last-token') {
			if (cfg.mode !== 'live-fake' || event.request.method !== 'GET')
				return finish(new Response(null, { status: 404 }));
			return finish(
				await cfg.account!.fetch(new Request(`https://account.internal${path}${url.search}`))
			);
		}
		const cookie = cookies.get(SESSION_COOKIE);
		const account = new AccountClient(cfg.account!, event, cookie);
		locals.account = account;
		if (cookie) {
			try {
				locals.me = await account.resolve();
			} catch (err) {
				if (err instanceof AccountProblem && err.code === 'session_invalid') {
					expiredCookie = clearSession(cookies);
					locals.account = new AccountClient(cfg.account!, event);
				} else if (err instanceof AccountProblem)
					return finish(
						new Response('Try again in a minute.', {
							status: 503,
							headers: err.retryAfter ? { 'Retry-After': err.retryAfter } : undefined
						})
					);
				else throw err;
			}
		}

		const me = locals.me;
		const redirect = (to: string) =>
			finish(new Response(null, { status: 303, headers: { location: to } }));
		const read = ['GET', 'HEAD'].includes(event.request.method);
		// A body without a length (streamed) is refused too: forms and the console's own
		// scripts always send one.
		const declared = event.request.headers.get('content-length');
		const length = declared === null ? NaN : Number(declared);
		if (
			!read &&
			(accountRoute(path) ||
				(path === '/billing' && cfg.liveBilling) ||
				(path === '/start' && locals.selfServe?.on)) &&
			event.request.body !== null
		) {
			if (declared === null) return finish(new Response('A length is required.', { status: 411 }));
			if (!Number.isFinite(length) || length > MAX_ACCOUNT_BODY)
				return finish(new Response('This request is too large.', { status: 413 }));
		}
		if (!read && (!publicRoute || me)) {
			const type = event.request.headers.get('content-type') ?? '';
			const form =
				!passkey && /^(application\/x-www-form-urlencoded|multipart\/form-data)\b/i.test(type);
			if (!me) {
				if (!form || !event.route.id)
					return finish(new Response('This request was refused.', { status: 403 }));
				const back = new URLSearchParams({
					ended: '1',
					next:
						path === '/two-factor'
							? twoFactorDestination(url)
							: nextPath(pathname + withoutAction(url))
				});
				const location = path === '/sign-out' ? '/sign-in' : `/sign-in?${back}`;
				// `use:enhance` reads a redirect as JSON, the way SvelteKit answers for an action.
				return event.request.headers.has('x-sveltekit-action')
					? finish(Response.json({ type: 'redirect', status: 303, location }))
					: redirect(location);
			}
			let csrf: FormDataEntryValue | null = event.request.headers.get('x-kofra-csrf');
			if (form && csrf === null)
				csrf =
					(
						await event.request
							.clone()
							.formData()
							.catch(() => null)
					)?.get('_csrf') ?? null;
			if (!checkCsrf(me.csrf, csrf)) {
				if (!csrf) return finish(new Response('This request was refused.', { status: 403 }));
				// The page was opened under an earlier sign-in: another tab signed in since.
				const message = 'You signed in again after this page was opened, so nothing was changed.';
				return finish(
					event.request.headers.get('accept')?.includes('text/html')
						? new Response(`${message} Go back, reload the page and try again.`, { status: 403 })
						: Response.json({ message, hint: 'Reload the page and try again.' }, { status: 403 })
				);
			}
		}
		if (path === '/start/first-put' && (!me || me.needs))
			return finish(
				new Response(JSON.stringify({ stored: false, signed_in: false }), {
					status: 401,
					headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
				})
			);
		const confirmingAccount =
			me?.needs === 'workspace' &&
			(path === '/confirm-identity' || path.startsWith('/confirm-identity/passkey/')) &&
			url.searchParams.get('next') === '/account';
		if (me?.needs && !stagePages[me.needs].includes(path) && !confirmingAccount) {
			const params = new URLSearchParams({
				next: nextPath(url.searchParams.get('next') ?? pathname + url.search)
			});
			if (me.needs === 'second_step') return redirect(`/two-factor?${params}`);
			if (me.needs === 'verify_email')
				return redirect(`/verify?${new URLSearchParams({ email: me.user.email })}`);
			if (path === '/start' && locals.selfServe?.on) return redirect('/welcome?next=%2Fstart');
			return redirect('/welcome');
		}
		if (!me && !publicRoute && event.route.id)
			return redirect(`/sign-in?${new URLSearchParams({ next: nextPath(pathname + url.search) })}`);

		const selected = cookies.get('kofra_ws');
		locals.member =
			me?.workspaces.find((ws) => ws.id === selected) ??
			me?.workspaces.find((ws) => ws.state === 'active') ??
			me?.workspaces[0] ??
			null;
		if (
			locals.member?.state === 'setting_up' &&
			event.route.id?.startsWith('/(app)/') &&
			!accountPage &&
			path !== '/workspace-status' &&
			!(path === '/start' && locals.selfServe?.on)
		)
			return redirect('/');
	}

	if (cfg.mode === 'live') {
		const me = locals.me;
		const workspace = locals.member;
		locals.workspace = liveWorkspace(
			workspace?.name ?? 'Your workspace',
			workspace?.role,
			cfg.liveBilling === true && workspace?.state === 'active' && workspace.role === 'owner'
		);
		const transport = async (input: RequestInfo | URL, init?: RequestInit) => {
			if (!workspace || workspace.state !== 'active' || !me)
				throw new Error('An active workspace is required.');
			const request = new Request(input, init);
			const assertion = await mintAssertion(
				cfg.assertionKey!,
				workspace.id,
				me.user.id,
				me.session.id,
				Math.floor(Date.now() / 1000)
			);
			request.headers.set('Authorization', `Bearer ${assertion}`);
			return cfg.api!.fetch(request);
		};
		locals.api = new Kofra({
			token: 'console',
			baseUrl: 'https://api.kofra.app',
			fetch: async (input, init) => sdkErrorResponse(await transport(input, init))
		});
		locals.apiFetch = (apiPath, init) => transport(new URL(apiPath, 'https://api.kofra.app'), init);
		// The workspace is part of the key: an upload link of one is not valid in another.
		const files = tokenKey(
			[...cfg.assertionKey!].map((b) => b.toString(16).padStart(2, '0')).join('') +
				`:files:${workspace?.id ?? ''}`
		);
		locals.files = new LiveFiles(locals.api, cfg.outbound, workspace?.role, files);
	} else {
		const { demo, api } = openDemo(url, cookies.get(demoCookieName(url)));
		locals.demo = demo;
		locals.api = api;
		locals.files = demoFiles(demo);
		locals.workspace = { ...DEMO_WORKSPACE, name: locals.member?.name ?? DEMO_WORKSPACE.name };
	}

	const response = finish(await resolve(event), true);
	if (locals.demo?.dirty && !locals.demoReset)
		response.headers.append('set-cookie', demoSetCookie(url, locals.demo));
	return response;
}
