import { expect, it, vi } from 'vitest';
import { actions } from './+page.server.js';

it.each([
	['/start', true, '/start'],
	['/start', false, '/welcome'],
	['//example.net/start', true, '/welcome']
])('resumes only the enabled self-serve start destination (%s, %s)', async (next, on, location) => {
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
});
