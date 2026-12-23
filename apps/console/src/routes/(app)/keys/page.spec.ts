import { describe, expect, it, vi } from 'vitest';
import { revokeProof } from '#lib/server/tenant0/revoke-proof.js';
import { tokenKey } from '#lib/server/tokens.js';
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

describe('a key list that stops before the end', () => {
	const id = 'TESTACCESSKEY0002';
	const now = Date.UTC(2026, 11, 1);
	const proofs = revokeProof(tokenKey('example-secret'), () => now);
	const revoked = async (search: Record<string, string>, next_cursor: string | null) => {
		const page = await load({
			locals: {
				revokeProof: proofs,
				api: { keys: { list: async () => ({ data: [{ id: 'TESTACCESSKEY0001' }], next_cursor }) } }
			},
			parent: async () => ({ account: { limits: { active_keys: 10 }, s3_endpoint: 'x' } }),
			url: new URL(`https://console.example/keys?${new URLSearchParams(search)}`)
		} as unknown as Parameters<typeof load>[0]);
		return page && { revoked: page.revoked, more: page.more };
	};

	it('confirms a revoke that comes with its proof', async () => {
		expect(await revoked({ revoked: id, proof: await proofs.seal(id) }, 'c1')).toEqual({
			revoked: id,
			more: true
		});
	});

	it.each([
		['no proof', async () => ({})],
		['a made-up proof', async () => ({ proof: 'yes' })],
		['the proof of another key', async () => ({ proof: await proofs.seal('TESTACCESSKEY0003') })],
		[
			'a proof signed with another secret',
			async () => ({ proof: await revokeProof(tokenKey('other'), () => now).seal(id) })
		],
		[
			'an old proof',
			async () => ({
				proof: await revokeProof(tokenKey('example-secret'), () => now - 7_200_000).seal(id)
			})
		]
	])('confirms nothing with %s', async (_, extra) => {
		expect(await revoked({ revoked: id, ...(await extra()) }, 'c1')).toEqual({
			revoked: null,
			more: true
		});
	});

	it('needs no proof when the list is complete', async () => {
		expect(await revoked({ revoked: id }, null)).toEqual({ revoked: id, more: false });
	});
});
