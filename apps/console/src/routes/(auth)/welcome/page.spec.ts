import { expect, it, vi } from 'vitest';
import { actions, load } from './+page.server.js';

it.each([
	['', false, '/welcome'],
	['/start', true, '/start'],
	['/start', false, '/welcome'],
	['//example.net/start', true, '/welcome']
])(
	'preserves the workspace creation response unless resuming self-serve (%s, %s)',
	async (next, on, location) => {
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
				locals: { account: { createWorkspace }, selfServe: { on } },
				cookies: { get: () => undefined }
			} as unknown as Parameters<typeof action>[0])
		).rejects.toMatchObject({ status: 303, location });
		expect(createWorkspace).toHaveBeenCalledExactlyOnceWith('Example workspace');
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
		locals: {
			account: {},
			me: { user: { totp: false }, workspaces: [{ state: 'setting_up' }] },
			selfServe: { on }
		}
	} as unknown as Parameters<typeof load>[0];
	expect(() => load(event)).toThrow(expect.objectContaining({ status: 303, location }));
});
