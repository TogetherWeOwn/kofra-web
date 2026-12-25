import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { AccountProblem } from '#lib/server/account/client.js';
import { actions } from './+page.server.js';
import Page from './+page.svelte';
import type { PageData } from './$types';

vi.mock('$app/paths', () => ({ resolve: () => '/sign-in' }));
vi.mock('$app/state', () => ({ page: { data: {} } }));
vi.mock('#lib/server/env.js', () => ({ publishedLegalVersion: async () => null }));

function renderSignup(data: Partial<PageData> = {}) {
	return render(Page, {
		props: {
			form: null,
			data: {
				mode: 'live',
				csrf: undefined,
				invite: false,
				open: false,
				plan: null,
				turnstileSiteKey: null,
				legalVersion: null,
				...data
			}
		}
	}).body;
}

it('gives visitors a path to pricing and sign-in when signup is closed', () => {
	const body = renderSignup();

	expect(body).toContain('Kofra is invite-only for now.');
	expect(body).toContain('href="https://kofra.app/pricing"');
	expect(body).toContain('href="/sign-in"');
	expect(body).not.toContain('<form');
});

it.each([null, 'payg'])('explains open signup before checkout with plan %s', (plan) => {
	const body = renderSignup({ open: true, turnstileSiteKey: 'synthetic-site-key', plan });

	expect(body).toContain('After you confirm your email and sign in');
	expect(body).toContain('Stripe Checkout before your first upload');
	expect(body).toContain('Creating an account is free.');
	expect(body).toContain('href="/sign-in"');
	expect(body).toContain('data-action="signup"');
	expect(body.includes('name="plan" value="payg"')).toBe(plan === 'payg');
});

it('keeps invite signup focused on accepting the invitation', () => {
	const body = renderSignup({ invite: true });

	expect(body).toContain('Create account');
	expect(body).not.toContain('Stripe Checkout');
	expect(body).not.toContain('href="https://kofra.app/pricing"');
	expect(body).not.toContain('data-action="signup"');
});

it('gives an invited user a sign-in retry when automatic sign-in is unavailable', async () => {
	const url = new URL('https://console.example/signup?invite=example');
	const signup = vi.fn(async () => {});
	const loginPassword = vi.fn(async () => {
		throw new AccountProblem(503, 'service_unavailable', '');
	});
	const set = vi.fn();
	const action = actions.default!;
	await expect(
		action({
			url,
			request: new Request(url, {
				method: 'POST',
				body: new URLSearchParams({
					email: 'new@example.com',
					name: 'New Customer',
					password: 'test password'
				})
			}),
			locals: { account: { signup, loginPassword } },
			cookies: { set }
		} as unknown as Parameters<typeof action>[0])
	).rejects.toMatchObject({ status: 303, location: '/verify?invited=1&email=new%40example.com' });
	expect(signup).toHaveBeenCalledOnce();
	expect(loginPassword).toHaveBeenCalledOnce();
	expect(set).not.toHaveBeenCalled();
});

it.each([
	{ on: false, turnstileSiteKey: 'synthetic-site-key' },
	{ on: true, turnstileSiteKey: null }
])('refuses open signup unless self-serve is on with its challenge: %o', async (selfServe) => {
	const url = new URL('https://console.example/signup');
	const signup = vi.fn(async () => {});
	const action = actions.default!;
	const result = await action({
		url,
		request: new Request(url, {
			method: 'POST',
			body: new URLSearchParams({
				email: 'new@example.com',
				name: 'New',
				password: 'test password'
			})
		}),
		locals: { account: { signup }, selfServe: { ...selfServe, webdavEndpoint: null } },
		cookies: { set: vi.fn() }
	} as unknown as Parameters<typeof action>[0]);
	expect(result).toMatchObject({ status: 403, data: { problem: { code: 'signup_closed' } } });
	expect(signup).not.toHaveBeenCalled();
});
