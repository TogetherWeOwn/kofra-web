import { expect, it, vi } from 'vitest';
import { actions, load } from './+page.server.js';

it.each([
	['', false, false, '/welcome'],
	['', false, true, '/'],
	['/start', true, false, '/start'],
	['/start', false, false, '/welcome'],
	['//example.net/start', true, false, '/welcome']
])(
	'preserves the workspace creation response (%s, self-serve %s, authenticator %s)',
	async (next, on, totp, location) => {
		const url = new URL('https://console.example/welcome?' + new URLSearchParams({ next }));
		const createWorkspace = vi.fn(async () => {});
		const action = actions.default!;
		await expect(
			action({
				url,
				request: new Request(url, {
					method: 'POST',
					body: new URLSearchParams({ name: 'Example workspace' })
				}),
				locals: { account: { createWorkspace }, me: { user: { totp } }, selfServe: { on } },
				cookies: { get: () => undefined, set: vi.fn(), delete: vi.fn() }
			} as unknown as Parameters<typeof action>[0])
		).rejects.toMatchObject({ status: 303, location });
		expect(createWorkspace).toHaveBeenCalledExactlyOnceWith(
			'Example workspace',
			expect.stringMatching(/^[0-9a-f-]{36}$/)
		);
	}
);

it.each([
	['', false, '/'],
	['/start', true, '/start'],
	['/start', false, '/'],
	['//example.net/start', true, '/']
])('continues from an existing workspace to the right page (%s, %s)', (next, on, location) => {
	const url = new URL('https://console.example/welcome?' + new URLSearchParams({ next }));
	const event = {
		url,
		cookies: { delete: vi.fn() },
		locals: {
			account: {},
			me: { user: { totp: false }, workspaces: [{ state: 'setting_up' }] },
			selfServe: { on }
		}
	} as unknown as Parameters<typeof load>[0];
	expect(() => load(event)).toThrow(expect.objectContaining({ status: 303, location }));
});
