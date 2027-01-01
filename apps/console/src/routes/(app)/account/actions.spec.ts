import { expect, it, vi } from 'vitest';
import { actions } from './+page.server.js';

it.each([
	{ enhanced: true, held: true, reads: 1 },
	{ enhanced: true, held: false, reads: 0 },
	{ enhanced: false, held: true, reads: 0 }
])(
	'redirects after removal when the factor read is unavailable ($enhanced, $held)',
	async ({ enhanced, held, reads }) => {
		const resolve = vi.fn().mockRejectedValue(new Error('Account read failed'));
		const totpDisable = vi.fn().mockResolvedValue(undefined);
		const event = {
			request: new Request('http://localhost/account?/totpDisable', {
				method: 'POST',
				headers: enhanced ? { 'x-sveltekit-action': 'true' } : {},
				body: new URLSearchParams(held ? { stay: '1' } : {})
			}),
			locals: { account: { resolve, totpDisable } }
		} as unknown as Parameters<typeof actions.totpDisable>[0];

		await expect(actions.totpDisable(event)).rejects.toMatchObject({
			status: 303,
			location: '/account#two-step'
		});
		expect(totpDisable).toHaveBeenCalledOnce();
		expect(resolve).toHaveBeenCalledTimes(reads);
	}
);

it('redirects with no factor snapshot when the read after removing a passkey fails', async () => {
	const removePasskey = vi.fn().mockResolvedValue(undefined);
	const resolve = vi.fn().mockRejectedValue(new Error('Account read failed'));
	const event = {
		request: new Request('http://localhost/account?/removePasskey', {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body: new URLSearchParams({ id: 'last-passkey', stay: '1' })
		}),
		locals: { account: { resolve, removePasskey } }
	} as unknown as Parameters<typeof actions.removePasskey>[0];

	await expect(actions.removePasskey(event)).rejects.toMatchObject({
		status: 303,
		location: '/account#passkeys'
	});
	expect(removePasskey).toHaveBeenCalledExactlyOnceWith('last-passkey');
	expect(resolve).toHaveBeenCalledOnce();
	expect(resolve.mock.invocationCallOrder[0]).toBeGreaterThan(
		removePasskey.mock.invocationCallOrder[0]!
	);
});
