import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { load } from './+page.server.js';

const T0 = Date.UTC(2026, 11, 5, 12);
beforeEach(() => {
	vi.useFakeTimers({ now: T0, toFake: ['Date'] });
});
afterEach(() => {
	vi.useRealTimers();
});

it('returns members without billing access to their workspace', async () => {
	const apiFetch = vi.fn();
	const event = {
		locals: {
			mode: 'live',
			selfServe: { on: true },
			member: { state: 'active', role: 'member' },
			workspace: { features: { billing: false } },
			apiFetch
		}
	} as unknown as Parameters<typeof load>[0];
	await expect(load(event)).rejects.toMatchObject({ status: 303, location: '/' });
	expect(apiFetch).not.toHaveBeenCalled();
});

function paidLoad(search: string, stepAt: string, keys: unknown[] | Error = []) {
	const state = { capacity_status: 'paid', options: [], pricing: { extra_per_gb: 0.01 } };
	const apiFetch = vi.fn(async (input: RequestInfo | URL) =>
		Response.json(String(input).includes('first-put') ? { stored: false } : state)
	);
	const list = vi.fn(async () => {
		if (keys instanceof Error) throw keys;
		return { data: keys, next_cursor: null };
	});
	const result = load({
		url: new URL(`https://console.example.test/start${search}`),
		cookies: { get: () => undefined },
		request: new Request('https://console.example.test/start'),
		platform: undefined,
		depends: vi.fn(),
		locals: {
			mode: 'live',
			selfServe: { on: true, webdavEndpoint: null },
			me: { user: { totp: false, passkeys: 0 }, session: { step_at: stepAt, level: 1 } },
			member: { id: 'ws_1', state: 'active' },
			workspace: { features: { billing: true } },
			apiFetch,
			api: { keys: { list } }
		}
	} as unknown as Parameters<typeof load>[0]) as Promise<{
		bucket: string;
		bucketHelp: string;
		resumed: boolean;
	}>;
	return { list, result };
}

const fresh = () => new Date(T0).toISOString();
const key = (name: string, created_at: string, ...grants: [string, string][]) => ({
	id: `KFKEY${created_at.slice(0, 4)}`,
	name,
	created_at,
	last_used_at: null,
	grants: grants.map(([bucket, access]) => ({ bucket, access }))
});

it('keeps the bucket name from the identity check and warns before a stale step', async () => {
	const stale = new Date(T0 - 11 * 60_000).toISOString();
	const data = await paidLoad('?bucket=team-photos', stale).result;
	expect(data.bucket).toBe('team-photos');
	expect(data.bucketHelp).toContain('confirm it’s you before it creates the key');
});

it('ignores an invalid kept name and skips the warning after a fresh step', async () => {
	const data = await paidLoad('?bucket=Not_Valid', fresh()).result;
	expect(data.bucket).toMatch(/^files-[0-9a-z]{6}$/);
	expect(data.bucketHelp).toContain('Lowercase letters');
	expect(data.bucketHelp).not.toContain('confirm it’s you');
});

describe('billing stage hold', () => {
	it.each([
		['paused', 'past_due', 'Your payment is overdue'],
		['awaiting_payment', 'incomplete', 'Waiting for your payment']
	])('explains a %s plan (%s)', async (capacity_status, status, title) => {
		const state = {
			capacity_status,
			status,
			checkout: false,
			plan: 'Standard',
			options: []
		};
		const data = (await load({
			url: new URL('https://console.example.test/start'),
			cookies: { get: () => undefined },
			request: new Request('https://console.example.test/start'),
			platform: undefined,
			depends: vi.fn(),
			locals: {
				mode: 'live',
				selfServe: { on: true, webdavEndpoint: null },
				member: { id: 'ws_1', state: 'active' },
				workspace: { features: { billing: true } },
				apiFetch: vi.fn(async () => Response.json({ ...state, pricing: { extra_per_gb: 0.01 } }))
			}
		} as unknown as Parameters<typeof load>[0])) as unknown as {
			stage: string;
			hold: { title: string } | null;
		};
		expect(data.stage).toBe('billing');
		expect(data.hold?.title).toBe(title);
	});
});

it('offers the bucket of the newest first-upload key to someone who left before uploading', async () => {
	const { list, result } = paidLoad('', fresh(), [
		key('First upload', '2026-12-01T10:00:00Z', ['old-photos', 'read_write']),
		key('First upload', '2026-12-02T10:00:00Z', ['team-photos', 'read_write']),
		key('Backups', '2026-12-03T10:00:00Z', ['backups', 'read_write']),
		key('First upload', '2026-12-04T10:00:00Z', ['a-bucket', 'read'])
	]);
	expect(await result).toMatchObject({ bucket: 'team-photos', resumed: true });
	expect(list).toHaveBeenCalledWith({ limit: 200 });
});

it('prefers a valid name carried back from the identity check to the started bucket', async () => {
	const started = [key('First upload', '2026-12-02T10:00:00Z', ['team-photos', 'read_write'])];
	const typed = await paidLoad('?bucket=holiday-photos', fresh(), started).result;
	expect(typed).toMatchObject({ bucket: 'holiday-photos', resumed: false });
	const same = await paidLoad('?bucket=team-photos', fresh(), started).result;
	expect(same).toMatchObject({ bucket: 'team-photos', resumed: true });
	const invalid = await paidLoad('?bucket=Not_Valid', fresh(), started).result;
	expect(invalid).toMatchObject({ bucket: 'team-photos', resumed: true });
});

it('suggests a new bucket name when no first-upload key exists or the keys cannot be read', async () => {
	const multi = key(
		'First upload',
		'2026-12-02T10:00:00Z',
		['a1b', 'read_write'],
		['c2d', 'read_write']
	);
	for (const keys of [[], [multi], new Error('unavailable')]) {
		const data = await paidLoad('', fresh(), keys).result;
		expect(data.bucket).toMatch(/^files-[0-9a-z]{6}$/);
		expect(data.resumed).toBe(false);
	}
});

describe('waiting stages', () => {
	const start = (search: string, state: string, billing: object) =>
		load({
			url: new URL(`https://console.example.test/start${search}`),
			cookies: { get: () => undefined },
			request: new Request('https://console.example.test/start'),
			platform: undefined,
			depends: vi.fn(),
			locals: {
				mode: 'live',
				selfServe: { on: true },
				member: { id: 'ws_1', state },
				workspace: { features: { billing: true } },
				apiFetch: vi.fn(async () => Response.json(billing))
			}
		} as unknown as Parameters<typeof load>[0]) as Promise<{
			stage: string;
			refresh: { equiv: string; content: string } | null;
			stalled: boolean;
		}>;
	const nothingYet = { capacity_status: 'none', options: [], pricing: { extra_per_gb: 0.01 } };

	it('reloads a new workspace every 3 s with the wait carried in the address', async () => {
		expect(await start('', 'setting_up', nothingYet)).toMatchObject({
			stage: 'setting_up',
			refresh: { equiv: 'refresh', content: '3;url=/start?waited=3' },
			stalled: false
		});
	});

	it('stops reloading a workspace that is still not ready after a minute', async () => {
		expect(await start('?waited=60', 'setting_up', nothingYet)).toMatchObject({
			stage: 'setting_up',
			refresh: null,
			stalled: true
		});
	});

	it('reloads while billing has no plan to offer every 5 s, then stops after a minute', async () => {
		expect(await start('?plan=pro', 'active', nothingYet)).toMatchObject({
			stage: 'waiting',
			refresh: { equiv: 'refresh', content: '5;url=/start?plan=pro&waited=5' },
			stalled: false
		});
		expect(await start('?waited=55', 'active', nothingYet)).toMatchObject({
			stage: 'waiting',
			refresh: { equiv: 'refresh', content: '5;url=/start?waited=60' },
			stalled: false
		});
		expect(await start('?waited=60', 'active', nothingYet)).toMatchObject({
			stage: 'waiting',
			refresh: null,
			stalled: true
		});
	});

	it('does not reload a paid workspace even when the address carries a wait', async () => {
		const paid = { capacity_status: 'paid', options: [], pricing: { extra_per_gb: 0.01 } };
		expect(await start('?waited=9', 'active', paid)).toMatchObject({
			stage: 'paid',
			refresh: null,
			stalled: false
		});
	});
});
