import { expect, test, vi } from 'vitest';
import { actions } from './+page.server.js';

test('confirming identity for a write key returns to the chosen bucket', async () => {
	const url = new URL('https://console.example/keys/new?bucket=first-upload');
	const create = vi.fn();
	const request = new Request(url, {
		method: 'POST',
		body: new URLSearchParams({ 'access:first-upload': 'read_write' })
	});
	const action = actions.default!;

	await expect(
		action({
			url,
			request,
			locals: {
				api: {
					buckets: { list: async () => ({ data: [{ name: 'first-upload' }], next_cursor: null }) },
					keys: { create }
				},
				files: {},
				me: {
					user: { totp: false, passkeys: 0 },
					session: { step_at: '2000-01-01T00:00:00.000Z', level: 1 }
				}
			}
		} as unknown as Parameters<typeof action>[0])
	).rejects.toMatchObject({
		status: 303,
		location: '/confirm-identity?next=%2Fkeys%2Fnew%3Fbucket%3Dfirst-upload'
	});
	expect(create).not.toHaveBeenCalled();
});
