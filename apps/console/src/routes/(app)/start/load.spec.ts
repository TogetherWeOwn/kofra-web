import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Start from './+page.svelte';
import { load } from './+page.server.js';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'example-csrf', canResumeSetup: true } } }));

const HTML_ENTITIES: Record<string, string> = {
	'&amp;': '&',
	'&quot;': '"',
	'&#39;': "'",
	'&lt;': '<',
	'&gt;': '>'
};

function decodeEntities(value: string) {
	return value.replace(/&(?:amp|quot|#39|lt|gt);/g, (entity) => HTML_ENTITIES[entity] ?? entity);
}

function parseMetaRefresh(head: string, currentUrl: URL) {
	const matches = [...head.matchAll(/<meta\b[^>]*\bhttp-equiv="refresh"[^>]*>/gi)];
	expect(matches.length).toBeLessThanOrEqual(1);
	const tag = matches[0]?.[0];
	if (!tag) return null;
	const contentMatch = /\bcontent="([^"]*)"/i.exec(tag);
	expect(contentMatch).not.toBeNull();
	const content = decodeEntities(contentMatch![1]!);
	const sep = /^(\d+)(?:\s*;\s*url=(.+))?$/i.exec(content.trim());
	expect(sep).not.toBeNull();
	const delay = Number(sep![1]);
	const nextUrl = sep![2] ? new URL(sep![2], currentUrl) : new URL(currentUrl);
	return { content, delay, nextUrl };
}

const emptyCookies = () => ({ getAll: () => [], get: () => undefined, set: vi.fn() });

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
		cookies: emptyCookies(),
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
			cookies: emptyCookies(),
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

	type ReplayStep = {
		memberState: string;
		billing?: object;
	};

	const chooseBilling = {
		capacity_status: 'awaiting_payment',
		status: 'none',
		checkout: true,
		plan: null,
		preferred_plan: 'payg',
		options: [
			{
				id: 'payg',
				label: 'Storage',
				interval: 'month',
				interval_count: 1,
				amount: 5,
				first_term_amount: null,
				minimum_monthly: 5,
				capacity_tb: null,
				downloads_tb: null,
				founders_spots_left: null
			},
			{
				id: 'capacity',
				label: 'Capacity',
				interval: 'month',
				interval_count: 1,
				amount: 20,
				first_term_amount: null,
				minimum_monthly: 20,
				capacity_tb: 5,
				downloads_tb: 15,
				founders_spots_left: null
			}
		],
		pricing: {
			extra_per_gb: 0.01,
			download_multiple: 3,
			tax_inclusive_regions: ['EU'],
			refund_window_days: 14
		},
		terms: { revision: 'a'.repeat(64) }
	};

	const heldBilling = {
		capacity_status: 'paused',
		status: 'past_due',
		checkout: false,
		plan: 'Standard',
		options: [],
		pricing: { extra_per_gb: 0.01 }
	};

	const paidBilling = {
		capacity_status: 'paid',
		status: 'active',
		checkout: false,
		plan: 'Standard',
		options: [],
		pricing: { extra_per_gb: 0.01 }
	};

	async function replayStart(
		initialSearch: string,
		stepAt: (stepIndex: number) => ReplayStep,
		maxReloads = 30
	) {
		const stages: string[] = [];

		async function nextLoad(
			currentUrl: URL,
			index: number,
			reloads: number,
			totalSeconds: number
		): Promise<{
			reloads: number;
			totalSeconds: number;
			stages: string[];
			data: PageProps['data'];
			head: string;
			body: string;
			url: URL;
		}> {
			if (index > maxReloads)
				throw new Error(
					`automatic refresh exceeded ${maxReloads} reloads (${totalSeconds}s) at ${currentUrl.pathname}${currentUrl.search}`
				);
			const step = stepAt(index);
			const billing = step.billing ?? nothingYet;
			const apiFetch = vi.fn(async (input: RequestInfo | URL) =>
				Response.json(String(input).includes('first-put') ? { stored: false } : billing)
			);
			const data = (await load({
				url: currentUrl,
				cookies: emptyCookies(),
				request: new Request(currentUrl),
				platform: undefined,
				depends: vi.fn(),
				locals: {
					mode: 'live',
					selfServe: { on: true, webdavEndpoint: null },
					me: { user: { totp: false, passkeys: 0 }, session: { step_at: fresh(), level: 1 } },
					member: { id: 'ws_1', state: step.memberState },
					workspace: { features: { billing: true } },
					apiFetch,
					api: { keys: { list: vi.fn(async () => ({ data: [], next_cursor: null })) } }
				}
			} as unknown as Parameters<typeof load>[0])) as unknown as PageProps['data'];
			stages.push(data.stage);
			const { head, body } = render(Start, { props: { data, form: null } });
			const meta = parseMetaRefresh(head, currentUrl);
			if (data.refresh === null) expect(meta).toBeNull();
			else if (data.refresh) expect(meta?.content).toBe(data.refresh.content);
			if (!meta) return { reloads, totalSeconds, stages, data, head, body, url: currentUrl };
			return nextLoad(meta.nextUrl, index + 1, reloads + 1, totalSeconds + meta.delay);
		}

		return nextLoad(new URL(`https://console.example.test/start${initialSearch}`), 0, 0, 0);
	}

	it('replays generated refresh URLs from setup to checkout wait until stalling, then resets on retry', async () => {
		const end = await replayStart('?plan=pro&bucket=team-photos', (i) => ({
			memberState: i < 4 ? 'setting_up' : 'active'
		}));
		expect(end.reloads).toBe(13);
		expect(end.totalSeconds).toBe(57);
		expect(end.data).toMatchObject({
			stage: 'waiting',
			refresh: null,
			stalled: true,
			retry: '/start?plan=pro&bucket=team-photos'
		});
		expect(end.head).not.toContain('http-equiv="refresh"');
		expect(end.body).toContain('Checkout is taking longer than expected');
		expect(end.body).toContain('This page stopped reloading itself.');
		expect(end.body).toContain('href="/billing"');
		expect(end.body).toContain('href="https://kofra.app/support"');

		const retryMatch = /<a href="([^"]+)"[^>]*>Check again<\/a>/.exec(end.body);
		expect(retryMatch).not.toBeNull();
		const retryUrl = new URL(decodeEntities(retryMatch![1]!), end.url);
		expect(`${retryUrl.pathname}${retryUrl.search}`).toBe('/start?plan=pro&bucket=team-photos');

		const retried = await replayStart(retryUrl.search, (i) =>
			i === 0 ? { memberState: 'active' } : { memberState: 'active', billing: chooseBilling }
		);
		expect(retried.reloads).toBe(1);
		expect(retried.totalSeconds).toBe(5);
		expect(retried.data.stage).toBe('choose');
	});

	it('bounds alternating setup and checkout waiting stages and drops form action keys', async () => {
		const setupFirst = await replayStart('?/checkout=&plan=pro', (i) => ({
			memberState: i % 2 === 0 ? 'setting_up' : 'active'
		}));
		expect(setupFirst.reloads).toBe(15);
		expect(setupFirst.totalSeconds).toBe(59);
		expect(setupFirst.url.search).toBe('?plan=pro&waited=59');
		expect(setupFirst.data).toMatchObject({
			stage: 'waiting',
			refresh: null,
			stalled: true,
			retry: '/start?plan=pro'
		});
		expect(setupFirst.head).not.toContain('http-equiv="refresh"');
		expect(setupFirst.body).toContain('Checkout is taking longer than expected');

		const waitingFirst = await replayStart('?plan=pro', (i) => ({
			memberState: i % 2 === 0 ? 'active' : 'setting_up'
		}));
		expect(waitingFirst.reloads).toBe(14);
		expect(waitingFirst.totalSeconds).toBe(56);
		expect(waitingFirst.url.search).toBe('?plan=pro&waited=56');
		expect(waitingFirst.data).toMatchObject({
			stage: 'waiting',
			refresh: null,
			stalled: true,
			retry: '/start?plan=pro'
		});
	});

	it('handles near-deadline transitions at 55 s and 57 s without crossing one minute', async () => {
		const setupThenStallSetup = await replayStart('', (i) => ({
			memberState: i < 4 || i >= 13 ? 'setting_up' : 'active'
		}));
		expect(setupThenStallSetup.reloads).toBe(14);
		expect(setupThenStallSetup.totalSeconds).toBe(60);
		expect(setupThenStallSetup.url.search).toBe('?waited=60');
		expect(setupThenStallSetup.data).toMatchObject({
			stage: 'setting_up',
			refresh: null,
			stalled: true
		});
		expect(setupThenStallSetup.head).not.toContain('http-equiv="refresh"');
		expect(setupThenStallSetup.body).toContain(
			'Setting up your workspace is taking longer than expected'
		);
		expect(setupThenStallSetup.body).not.toContain('href="/billing"');

		const setupAt57ThenWaitingAt60 = await replayStart('', (i) => ({
			memberState: i < 4 || i === 13 ? 'setting_up' : 'active'
		}));
		expect(setupAt57ThenWaitingAt60.reloads).toBe(14);
		expect(setupAt57ThenWaitingAt60.totalSeconds).toBe(60);
		expect(setupAt57ThenWaitingAt60.data).toMatchObject({
			stage: 'waiting',
			refresh: null,
			stalled: true
		});
		expect(setupAt57ThenWaitingAt60.body).toContain('Checkout is taking longer than expected');
		expect(setupAt57ThenWaitingAt60.body).toContain('href="/billing"');

		const wait55ThenSetup58 = await replayStart('', (i) => ({
			memberState: i < 11 ? 'active' : 'setting_up'
		}));
		expect(wait55ThenSetup58.reloads).toBe(12);
		expect(wait55ThenSetup58.totalSeconds).toBe(58);
		expect(wait55ThenSetup58.url.search).toBe('?waited=58');
		expect(wait55ThenSetup58.data).toMatchObject({
			stage: 'setting_up',
			refresh: null,
			stalled: true
		});
	});

	it('exits cleanly without reloading when workspace and billing become ready mid-wait or at 60 s', async () => {
		const choose = await replayStart('?plan=capacity', (i) =>
			i === 0
				? { memberState: 'setting_up' }
				: i === 1
					? { memberState: 'active' }
					: i === 2
						? { memberState: 'setting_up' }
						: { memberState: 'active', billing: chooseBilling }
		);
		expect(choose.reloads).toBe(3);
		expect(choose.totalSeconds).toBe(11);
		expect(choose.data).toMatchObject({
			stage: 'choose',
			refresh: null,
			stalled: false,
			preferredPlan: 'capacity'
		});
		expect(choose.head).not.toContain('http-equiv="refresh"');
		expect(choose.body).toContain('1. Choose your plan');
		expect(choose.body).toMatch(/<option value="capacity"[^>]*selected/);

		const billing = await replayStart('', (i) =>
			i === 0
				? { memberState: 'setting_up' }
				: i === 1
					? { memberState: 'active' }
					: { memberState: 'active', billing: heldBilling }
		);
		expect(billing.reloads).toBe(2);
		expect(billing.totalSeconds).toBe(8);
		expect(billing.data).toMatchObject({ stage: 'billing', refresh: null, stalled: false });
		expect(billing.head).not.toContain('http-equiv="refresh"');
		expect(billing.body).toContain('Your payment is overdue');
		expect(billing.body).toContain('href="/billing"');

		const paid = await replayStart('?bucket=team-photos', (i) =>
			i === 0
				? { memberState: 'setting_up' }
				: i === 1
					? { memberState: 'active' }
					: { memberState: 'active', billing: paidBilling }
		);
		expect(paid.reloads).toBe(2);
		expect(paid.totalSeconds).toBe(8);
		expect(paid.data).toMatchObject({
			stage: 'paid',
			refresh: null,
			stalled: false,
			bucket: 'team-photos'
		});
		expect(paid.head).not.toContain('http-equiv="refresh"');
		expect(paid.body).toContain('2. Create your first bucket and key');
		expect(paid.body).toContain('value="team-photos"');

		const checkoutReturn = await replayStart('?checkout=done', (i) =>
			i === 0 ? { memberState: 'setting_up' } : { memberState: 'active' }
		);
		expect(checkoutReturn.reloads).toBe(1);
		expect(checkoutReturn.totalSeconds).toBe(3);
		expect(checkoutReturn.data).toMatchObject({
			stage: 'checkout_return',
			refresh: null,
			stalled: false
		});
		expect(checkoutReturn.head).not.toContain('http-equiv="refresh"');
		expect(checkoutReturn.body).toContain('Confirming your payment.');

		const readyAtExactLimit = await replayStart('?plan=capacity', (i) =>
			i < 4 || i === 13
				? { memberState: 'setting_up' }
				: i < 13
					? { memberState: 'active' }
					: { memberState: 'active', billing: chooseBilling }
		);
		expect(readyAtExactLimit.reloads).toBe(14);
		expect(readyAtExactLimit.totalSeconds).toBe(60);
		expect(readyAtExactLimit.url.search).toBe('?plan=capacity&waited=60');
		expect(readyAtExactLimit.data).toMatchObject({
			stage: 'choose',
			refresh: null,
			stalled: false,
			preferredPlan: 'capacity'
		});
		expect(readyAtExactLimit.head).not.toContain('http-equiv="refresh"');
		expect(readyAtExactLimit.body).toContain('1. Choose your plan');
	});
});
