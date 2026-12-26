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
					body: new URLSearchParams({ name: 'Example workspace', key: 'ignored-browser-key' })
				}),
				locals: { account: { createWorkspace }, me: { user: { totp } }, selfServe: { on } },
				cookies: { get: () => undefined }
			} as unknown as Parameters<typeof action>[0])
		).rejects.toMatchObject({ status: 303, location });
		expect(createWorkspace).toHaveBeenCalledExactlyOnceWith('Example workspace', 'first-workspace');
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

it('loads only the default workspace name without creating a cookie or key', () => {
	const set = vi.fn();
	const event = {
		url: new URL('https://console.example/welcome'),
		cookies: { get: () => undefined, set, delete: vi.fn() },
		locals: {
			account: {},
			me: { user: { name: 'Ada Lovelace', totp: false }, workspaces: [] },
			selfServe: { on: false }
		}
	} as unknown as Parameters<typeof load>[0];
	expect(load(event)).toEqual({ name: "Ada's workspace" });
	expect(set).not.toHaveBeenCalled();
});
