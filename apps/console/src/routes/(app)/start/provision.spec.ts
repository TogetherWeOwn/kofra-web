import { KofraError } from '@kofra/api';
import { describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server.js';

vi.mock('$app/paths', () => ({ resolve: (id: string) => id }));

const provision = actions.provision!;
const paidState = { capacity_status: 'paid' };
const body = {
	body: { name: 'First upload', grants: [{ bucket: 'files-ab12cd', access: 'read_write' }] }
};

/** `secrets[n]` is the secret of the n-th create answer; null is a replay without one. */
function event(secrets: (string | null)[], revokeError?: KofraError) {
	let n = 0;
	const create = vi.fn(async () => {
		const secret = secrets[n++] ?? null;
		return {
			id: `KFKEY00000000${n}`,
			name: 'First upload',
			grants: [{ bucket: 'files-ab12cd', access: 'read_write' }],
			secret_access_key: secret,
			s3_endpoint: 'https://s3.example.test'
		};
	});
	const revoke = vi.fn(async () => {
		if (revokeError) throw revokeError;
		return undefined;
	});
	const set = vi.fn();
	const form = new FormData();
	form.set('bucket', 'files-ab12cd');
	return {
		create,
		revoke,
		set,
		event: {
			request: new Request('https://console.example.test/start?/provision', {
				method: 'POST',
				body: form
			}),
			cookies: { get: () => undefined, set, delete: vi.fn() },
			locals: {
				mode: 'live',
				selfServe: { on: true, turnstileSiteKey: null, webdavEndpoint: null },
				me: null,
				member: { id: 'ws_1', state: 'active' },
				workspace: { features: { billing: true } },
				apiFetch: async () => Response.json(paidState),
				api: {
					buckets: { create: vi.fn(async () => ({ name: 'files-ab12cd' })) },
					keys: { create, revoke }
				}
			}
		} as unknown as Parameters<typeof provision>[0]
	};
}

const problem = (status: number, code: string) =>
	new KofraError({
		type: 't',
		title: 'Refused',
		status,
		code,
		detail: 'Refused.',
		hint: '',
		docs_url: 'u',
		request_id: 'req_1',
		retryable: false
	});

describe('/start provision', () => {
	it('keeps the bucket name first, then creates the key with a stable idempotency key', async () => {
		const { create, revoke, set, event: e } = event(['EXAMPLEsecret']);
		const result = (await provision(e)) as { created: Record<string, unknown> };
		expect(set).toHaveBeenCalledWith(
			'__Host-kofra_first_bucket',
			'files-ab12cd',
			expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' })
		);
		expect(create).toHaveBeenCalledExactlyOnceWith(body, {
			idempotencyKey: 'first-upload:ws_1:files-ab12cd'
		});
		expect(revoke).not.toHaveBeenCalled();
		expect(result.created).toMatchObject({
			secret: 'EXAMPLEsecret',
			bucket: 'files-ab12cd',
			replaced: false
		});
	});

	it('revokes a replayed key whose secret was never shown and shows a new one', async () => {
		const { create, revoke, event: e } = event([null, 'NEWsecret']);
		const result = (await provision(e)) as { created: Record<string, unknown> };
		expect(revoke).toHaveBeenCalledExactlyOnceWith({ key_id: 'KFKEY000000001' });
		expect(create).toHaveBeenNthCalledWith(2, body, {
			idempotencyKey: 'first-upload:ws_1:files-ab12cd:2'
		});
		expect(revoke.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[1]!);
		expect(result.created).toMatchObject({
			id: 'KFKEY000000002',
			secret: 'NEWsecret',
			replaced: true
		});
	});

	it('goes on when an earlier attempt already revoked the replayed key', async () => {
		const { revoke, event: e } = event([null, null, 'THIRDsecret'], problem(404, 'key_not_found'));
		const result = (await provision(e)) as { created: Record<string, unknown> };
		expect(revoke).toHaveBeenCalledTimes(2);
		expect(result.created).toMatchObject({ secret: 'THIRDsecret' });
	});

	it('creates nothing more when the orphan key cannot be revoked', async () => {
		const { create, event: e } = event([null, 'unused'], problem(503, 'service_unavailable'));
		const result = (await provision(e)) as { status: number; data: { problem?: unknown } };
		expect(result.status).toBe(400);
		expect(result.data.problem).toBeDefined();
		expect(create).toHaveBeenCalledOnce();
	});
});
