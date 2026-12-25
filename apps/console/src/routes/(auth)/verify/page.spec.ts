import { describe, expect, it, vi } from 'vitest';
import { AccountProblem } from '#lib/server/account/client.js';
import type { VerifyAnswer } from '#lib/server/account/types.js';
import { actions } from './+page.server.js';

const confirm = actions.confirm!;

function confirmation(on: boolean, verifyEmail: (token: string) => Promise<VerifyAnswer>) {
	return confirm({
		request: new Request('https://console.example/verify?/confirm', {
			method: 'POST',
			body: new URLSearchParams({ token: 'test-confirmation' })
		}),
		locals: { account: { verifyEmail }, selfServe: { on } }
	} as Parameters<typeof confirm>[0]);
}

describe('email confirmation continuation', () => {
	it.each([
		[true, '/sign-in?verified=1&next=%2Fstart'],
		[false, '/sign-in?verified=1']
	])('sets the post-login path when self-serve is %s', async (on, location) => {
		const verifyEmail = vi.fn(async () => ({ state: 'verified', what: 'address' }) as const);
		await expect(confirmation(on, verifyEmail)).rejects.toMatchObject({ status: 303, location });
		expect(verifyEmail).toHaveBeenCalledExactlyOnceWith('test-confirmation', undefined);
	});

	it('keeps the address change confirmation on the same page', async () => {
		await expect(
			confirmation(true, async () => ({ state: 'verified', what: 'email_changed' }))
		).resolves.toEqual({ changed: true });
	});

	it('returns the usual confirmation error for an expired link', async () => {
		const result = await confirmation(true, async () => {
			throw new AccountProblem(400, 'token_invalid', '');
		});
		expect(result).toMatchObject({ status: 400, data: { problem: { code: 'token_invalid' } } });
	});
});
