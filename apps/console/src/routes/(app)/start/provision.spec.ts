import { describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server.js';

const provision = actions.provision!;

vi.mock('$app/paths', () => ({ resolve: (id: string) => id }));

const paidState = { capacity_status: 'paid' };

function event(secret: string | null) {
	const create = vi.fn(async () => ({
		id: 'KFKEY0000000001',
		name: 'First upload',
		grants: [{ bucket: 'files-ab12cd', access: 'read_write' }],
		secret_access_key: secret,
		s3_endpoint: 'https://s3.example.test'
	}));
	const form = new FormData();
	form.set('bucket', 'files-ab12cd');
	return {
		create,
		event: {
			request: new Request('https://console.example.test/start?/provision', {
				method: 'POST',
				body: form
			}),
			cookies: { get: () => undefined, set: vi.fn(), delete: vi.fn() },
			locals: {
				mode: 'live',
				selfServe: { on: true, turnstileSiteKey: null, webdavEndpoint: null },
				me: null,
				member: { id: 'ws_1', state: 'active' },
				workspace: { features: { billing: true } },
				apiFetch: async () => Response.json(paidState),
				api: {
					buckets: { create: vi.fn(async () => ({ name: 'files-ab12cd' })) },
					keys: { create }
				}
			}
		} as unknown as Parameters<typeof provision>[0]
	};
}

describe('/start provision', () => {
	it('creates the key with a stable idempotency key and shows the secret once', async () => {
		const { create, event: e } = event('EXAMPLEsecret');
		const result = (await provision(e)) as { created: Record<string, unknown> };
		expect(create).toHaveBeenCalledWith(
			{
				body: { name: 'First upload', grants: [{ bucket: 'files-ab12cd', access: 'read_write' }] }
			},
			{ idempotencyKey: 'first-upload:ws_1:files-ab12cd' }
		);
		expect(result.created).toMatchObject({ secret: 'EXAMPLEsecret', bucket: 'files-ab12cd' });
	});

	it('shows the key without a secret when the request is a replay', async () => {
		const { event: e } = event(null);
		const result = (await provision(e)) as { created: Record<string, unknown> };
		expect(result.created).toMatchObject({ id: 'KFKEY0000000001', secret: null });
	});
});
