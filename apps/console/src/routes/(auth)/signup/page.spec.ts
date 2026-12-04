import { expect, it, vi } from 'vitest';
import { AccountProblem } from '#lib/server/account/client.js';
import { actions } from './+page.server.js';

vi.mock('#lib/server/env.js', () => ({ publishedLegalVersion: async () => null }));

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
