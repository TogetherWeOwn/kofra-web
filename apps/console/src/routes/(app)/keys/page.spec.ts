import { expect, it, vi } from 'vitest';
import { load as loadLayout } from '../+layout.server.js';
import { load } from './+page.server.js';

it('shares the account request with the shell while listing keys in parallel', async () => {
	const summary = {
		limits: { active_keys: 10 },
		s3_endpoint: 'https://storage.example',
		deletion: { confirm_by: '2026-12-10T00:00:00Z' }
	};
	const pending = Promise.withResolvers<typeof summary>();
	const get = vi.fn(() => pending.promise);
	const keys = [{ id: 'TESTACCESSKEY0001' }];
	const list = vi.fn(async () => ({ data: keys }));
	const locals = {
		mode: 'live',
		member: { state: 'active' },
		workspace: { name: 'Example workspace' },
		api: { account: { get }, keys: { list } }
	};
	const layout = loadLayout({ locals, route: { id: '/(app)/keys' } } as unknown as Parameters<
		typeof loadLayout
	>[0]);
	const revoked = 'TESTACCESSKEY0002';
	const page = load({
		locals,
		parent: () => layout,
		url: new URL(`https://console.example/keys?revoked=${revoked}`)
	} as unknown as Parameters<typeof load>[0]);

	expect(list).toHaveBeenCalledExactlyOnceWith({ limit: 200 });
	pending.resolve(summary);
	await expect(layout).resolves.toMatchObject({ account: summary });
	await expect(page).resolves.toMatchObject({
		keys,
		limit: summary.limits.active_keys,
		endpoint: summary.s3_endpoint,
		revoked
	});
	expect(get).toHaveBeenCalledTimes(1);
});

it.each(['TESTACCESSKEY0001', '<b>x</b>'])(
	'announces no revoke for %s, which is still listed or not a key ID',
	async (revoked) => {
		const page = await load({
			locals: { api: { keys: { list: async () => ({ data: [{ id: 'TESTACCESSKEY0001' }] }) } } },
			parent: async () => ({ account: { limits: { active_keys: 10 }, s3_endpoint: 'x' } }),
			url: new URL(`https://console.example/keys?${new URLSearchParams({ revoked })}`)
		} as unknown as Parameters<typeof load>[0]);
		expect(page).toMatchObject({ revoked: null });
	}
);
