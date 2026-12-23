import { isRedirect } from '@sveltejs/kit';
import { KofraError } from '@kofra/api';
import { describe, expect, it, vi } from 'vitest';
import { actions, load } from './+page.server.js';

vi.mock('$app/paths', () => ({ resolve: (id: string) => id }));

it('offers the revoke when the list that holds the key name cannot be read', async () => {
	const plan = { dry_run: true };
	const keys = {
		revoke: async () => plan,
		list: async () => {
			throw new Error('The key list is too long.');
		}
	};
	expect(
		await load({ params: { id: 'EXAMPLEKEY0000000001' }, locals: { api: { keys } } } as never)
	).toMatchObject({ id: 'EXAMPLEKEY0000000001', name: null, plan });
});

describe('after the revoke', () => {
	const id = 'EXAMPLEKEY0000000001';
	const submit = async (next_cursor: string | null, revoke: () => Promise<void>) => {
		const body = new FormData();
		body.set('confirm', 'yes');
		const event = {
			params: { id },
			request: new Request('https://console.example/', { method: 'POST', body }),
			locals: {
				revokeProof: { seal: async (key: string) => `signed-${key}` },
				api: { keys: { list: async () => ({ data: [], next_cursor }), revoke } }
			}
		};
		try {
			return await actions.default!(event as never);
		} catch (err) {
			if (isRedirect(err)) return err.location;
			throw err;
		}
	};

	it('sends proof along only when the key list cannot show that the key is gone', async () => {
		expect(await submit(null, async () => {})).toBe(`/keys?revoked=${id}`);
		expect(await submit('c1', async () => {})).toBe(`/keys?revoked=${id}&proof=signed-${id}`);
	});

	it('confirms nothing when storage refuses', async () => {
		const refuse = async () => {
			throw new KofraError({
				status: 503,
				code: 'service_unavailable',
				detail: 'Storage is busy.'
			} as never);
		};
		expect(await submit('c1', refuse)).toMatchObject({
			data: { problem: { message: 'Storage is busy.' } }
		});
	});
});
