import { KofraError } from '@kofra/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { actions } from './+page.server.js';

vi.mock('$app/paths', () => ({ resolve: (id: string) => id }));

const T0 = Date.UTC(2026, 11, 5, 12);
beforeEach(() => {
	vi.useFakeTimers({ now: T0, toFake: ['Date'] });
});
afterEach(() => {
	vi.useRealTimers();
});

const provision = actions.provision!;
const replace = actions.replace!;
const grants = [{ bucket: 'files-ab12cd', access: 'read_write' }];
const body = { body: { name: 'First upload', grants } };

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

function event(
	fields: Record<string, string>,
	o: {
		secret?: string | null;
		listed?: {
			id: string;
			name?: string;
			created_at?: string;
			grants: { bucket: string; access: string }[];
		}[];
		revokeError?: unknown;
	} = {}
) {
	const create = vi.fn(async () => ({
		id: 'KFKEY000000002',
		name: 'First upload',
		grants,
		secret_access_key: o.secret === undefined ? 'EXAMPLEsecret' : o.secret,
		s3_endpoint: 'https://s3.example.test'
	}));
	const revoke = vi.fn(async () => {
		if (o.revokeError) throw o.revokeError;
		return undefined;
	});
	const list = vi.fn(async () => ({ data: o.listed ?? [], next_cursor: null }));
	const set = vi.fn();
	const form = new FormData();
	for (const [k, v] of Object.entries(fields)) form.set(k, v);
	return {
		create,
		revoke,
		set,
		event: {
			request: new Request('https://console.example.test/start', { method: 'POST', body: form }),
			cookies: { getAll: () => [], get: () => undefined, set, delete: vi.fn() },
			locals: {
				mode: 'live',
				selfServe: { on: true, turnstileSiteKey: null, webdavEndpoint: null },
				me: null,
				member: { id: 'ws_1', state: 'active' },
				workspace: { features: { billing: true } },
				apiFetch: async () => Response.json({ capacity_status: 'paid' }),
				api: {
					buckets: { create: vi.fn(async () => ({ name: 'files-ab12cd' })) },
					keys: { create, revoke, list }
				}
			}
		} as unknown as Parameters<typeof provision>[0]
	};
}

it('keeps the typed bucket name through the identity check for a stale sign-in step', async () => {
	const { create, event: e } = event({ bucket: 'team-photos' });
	(e.locals as { me: unknown }).me = {
		user: { totp: false, passkeys: 0 },
		session: { step_at: new Date(T0 - 11 * 60_000).toISOString(), level: 1 }
	};
	await expect(provision(e)).rejects.toMatchObject({
		status: 303,
		location: '/confirm-identity?next=%2Fstart%3Fbucket%3Dteam-photos'
	});
	expect(create).not.toHaveBeenCalled();
});

it('keeps the bucket name through the identity check before replacing a key', async () => {
	const { revoke, event: e } = event({ bucket: 'team-photos', key_id: 'KFKEY000000001' });
	(e.locals as { me: unknown }).me = {
		user: { totp: false, passkeys: 0 },
		session: { step_at: new Date(T0 - 11 * 60_000).toISOString(), level: 1 }
	};
	await expect(replace(e)).rejects.toMatchObject({
		status: 303,
		location: '/confirm-identity?next=%2Fstart%3Fbucket%3Dteam-photos'
	});
	expect(revoke).not.toHaveBeenCalled();
});

type Result = {
	status?: number;
	created?: Record<string, unknown>;
	replay?: Record<string, unknown>;
	data?: { problem?: { message: string }; replay?: unknown };
};

describe('/start provision', () => {
	it.each([
		{
			label: 'payment pending',
			billing: () => Response.json({ status: 'checkout_pending', capacity_status: 'paused' }),
			status: 409,
			message: 'Your payment is not confirmed yet.'
		},
		{
			label: 'card removed',
			billing: () =>
				Response.json({
					status: 'checkout_pending',
					capacity_status: 'paused',
					card_missing: true
				}),
			status: 409,
			message: 'Paid storage is paused because your subscription has no card.'
		},
		{
			label: 'Billing unavailable',
			billing: () => new Response(null, { status: 503 }),
			status: 503,
			message: 'Billing is temporarily unavailable.'
		}
	])('creates nothing with $label and explains why', async ({ billing, status, message }) => {
		const bucket = 'files-ab12cd';
		const { create, event: e } = event({ bucket });
		e.locals.apiFetch = vi.fn(async () => billing());
		expect(await provision(e)).toMatchObject({ status, data: { bucket, problem: { message } } });
		expect(e.locals.apiFetch).toHaveBeenCalledExactlyOnceWith('/billing/v1/state', undefined);
		expect(e.locals.api!.buckets.create).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
	});

	it('creates the key with a stable idempotency key and stores only the completion marker', async () => {
		const { create, revoke, set, event: e } = event({ bucket: 'files-ab12cd' });
		const result = (await provision(e)) as Result;
		expect(create).toHaveBeenCalledExactlyOnceWith(body, {
			idempotencyKey: 'first-upload:ws_1:files-ab12cd'
		});
		expect(revoke).not.toHaveBeenCalled();
		expect(set).toHaveBeenCalledExactlyOnceWith(
			expect.stringMatching(/^__Host-kofra_bucket_/),
			`${T0}:`,
			{ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 1800 }
		);
		expect(result.created).toMatchObject({ secret: 'EXAMPLEsecret', bucket: 'files-ab12cd' });
	});

	it.each(['buckets', 'keys'] as const)(
		'saves the first bucket choice when %s.create fails',
		async (resource) => {
			const bucket = 'team-photos';
			const { set, event: e } = event({ bucket });
			vi.mocked(e.locals.api[resource].create).mockRejectedValueOnce(problem(409, 'conflict'));
			expect(await provision(e)).toMatchObject({ status: 409, data: { bucket } });
			expect(set).toHaveBeenCalledExactlyOnceWith(
				expect.stringMatching(/^__Host-kofra_bucket_/),
				`${T0}:${bucket}`,
				expect.objectContaining({ maxAge: 1800 })
			);
		}
	);

	it('lowercases a capitalized bucket name instead of refusing it', async () => {
		const { create, event: e } = event({ bucket: ' Files-AB12cd ' });
		const result = (await provision(e)) as Result;
		expect(e.locals.api!.buckets.create).toHaveBeenCalledExactlyOnceWith({
			body: { name: 'files-ab12cd' }
		});
		expect(create).toHaveBeenCalledExactlyOnceWith(body, {
			idempotencyKey: 'first-upload:ws_1:files-ab12cd'
		});
		expect(result.created).toMatchObject({ bucket: 'files-ab12cd' });
	});

	it('refuses a name longer than 63 characters', async () => {
		const bucket = 'a'.repeat(64);
		const { create, event: e } = event({ bucket });
		const result = (await provision(e)) as Result;
		expect(result).toMatchObject({ status: 400, data: { bucket, invalid: 'bucket' } });
		expect(create).not.toHaveBeenCalled();
	});

	it('still refuses a name that is invalid in any case', async () => {
		const { create, event: e } = event({ bucket: 'My_Files' });
		const result = (await provision(e)) as Result;
		expect(result).toMatchObject({ status: 400, data: { bucket: 'my_files', invalid: 'bucket' } });
		expect(create).not.toHaveBeenCalled();
	});

	it('shows a replayed key by ID and revokes nothing on its own', async () => {
		const { revoke, event: e } = event({ bucket: 'files-ab12cd' }, { secret: null });
		const result = (await provision(e)) as Result;
		expect(result).toEqual({ replay: { id: 'KFKEY000000002', bucket: 'files-ab12cd' } });
		expect(revoke).not.toHaveBeenCalled();
	});

	it('offers the live key when the replayed one was replaced and revoked', async () => {
		const first = (id: string, created_at: string, bucket = 'files-ab12cd') => ({
			id,
			name: 'First upload',
			created_at,
			grants: [{ bucket, access: 'read_write' }]
		});
		const listed = [
			first('KFKEY000000003', '2026-12-02T10:00:00Z'),
			first('KFKEY000000004', '2026-12-03T10:00:00.5Z'),
			first('KFKEY000000005', '2026-12-04T10:00:00Z', 'other-bucket'),
			first('KFKEY000000006', '2026-12-03T10:00:00Z')
		];
		const { revoke, event: e } = event({ bucket: 'files-ab12cd' }, { secret: null, listed });
		const result = (await provision(e)) as Result;
		expect(result).toEqual({ replay: { id: 'KFKEY000000004', bucket: 'files-ab12cd' } });
		expect(revoke).not.toHaveBeenCalled();
	});
});

describe('/start replace', () => {
	const fields = { bucket: 'files-ab12cd', key_id: 'KFKEY000000001' };
	const listed = [{ id: 'KFKEY000000001', grants }];

	it('revokes the key, then creates a new one under a fresh idempotency key', async () => {
		const { create, revoke, event: e } = event(fields, { listed, secret: 'NEWsecret' });
		const result = (await replace(e)) as Result;
		expect(revoke).toHaveBeenCalledExactlyOnceWith({ key_id: 'KFKEY000000001' });
		expect(create).toHaveBeenCalledExactlyOnceWith(body, {
			idempotencyKey: 'first-upload:ws_1:files-ab12cd:replace:KFKEY000000001'
		});
		expect(revoke.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]!);
		expect(result.created).toMatchObject({ secret: 'NEWsecret', replaced: true });
	});

	it('finds the key after an empty page whose cursor moved', async () => {
		const { revoke, event: e } = event(fields, { listed });
		const list = vi.mocked(e.locals.api!.keys.list);
		list.mockResolvedValueOnce({ data: [], next_cursor: 'moved' });
		expect(((await replace(e)) as Result).created).toMatchObject({ replaced: true });
		expect(revoke).toHaveBeenCalledExactlyOnceWith({ key_id: 'KFKEY000000001' });
		expect(list.mock.calls).toEqual([[{ limit: 200 }], [{ limit: 200, cursor: 'moved' }]]);
	});

	it('goes on when the key is already gone', async () => {
		const { create, event: e } = event(fields, {
			listed,
			revokeError: problem(404, 'key_not_found')
		});
		expect(((await replace(e)) as Result).created).toMatchObject({ replaced: true });
		expect(create).toHaveBeenCalledOnce();
	});

	it.each([
		['still in progress', problem(409, 'idempotency_key_in_use')],
		['rate limited', problem(429, 'rate_limited')],
		['unavailable', problem(503, 'service_unavailable')],
		['unreachable', new TypeError('fetch failed')]
	])('creates nothing while the revoke is %s', async (_, revokeError) => {
		const { create, event: e } = event(fields, { listed, revokeError });
		const result = (await replace(e)) as Result;
		expect(create).not.toHaveBeenCalled();
		expect(result.status).toBe(409);
		expect(result.data?.problem?.message).toBe(
			'The earlier key is still being revoked. Try again in a minute.'
		);
	});

	it.each([
		['not in this workspace', []],
		[
			'scoped to another bucket',
			[{ id: 'KFKEY000000001', grants: [{ bucket: 'other', access: 'read_write' }] }]
		]
	])('refuses a key %s', async (_, keys) => {
		const { create, revoke, event: e } = event(fields, { listed: keys });
		const result = (await replace(e)) as Result;
		expect(result.status).toBe(404);
		expect(revoke).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
	});
});
