import { KofraError } from '@kofra/api';
import { isActionFailure, type RequestEvent } from '@sveltejs/kit';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import { SESSION_COOKIE } from '#lib/server/account/session.js';
import type { BillingState } from '#lib/server/billing.js';
import { readConfig } from '#lib/server/config.js';
import { handleLive } from '#lib/server/live.js';
import { actions, load as startLoad } from '../start/+page.server.js';
import StartPage from '../start/+page.svelte';
import { actions as billingActions, load } from './+page.server.js';
import Page from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: {} } }));

type Capacity = Pick<BillingState, 'status' | 'capacity_status' | 'card_missing'>;

function cookieJar(values = new Map<string, string>()) {
	return {
		get: (name: string) => values.get(name),
		getAll: () => Array.from(values, ([name, value]) => ({ name, value })),

		// Each request sees a snapshot. Only its Set-Cookie headers reach other tabs.
		request() {
			const snapshot = cookieJar(new Map(values));
			const deliver = () => {
				for (const [name] of snapshot.delete.mock.calls) values.delete(name);
				for (const [name, value] of snapshot.set.mock.calls) values.set(name, value);
			};
			return { cookies: snapshot, deliver };
		},
		set: vi.fn((name: string, value: string) => values.set(name, value)),
		delete: vi.fn((name: string) => values.delete(name))
	};
}

type Visit = {
	cookies?: ReturnType<typeof cookieJar>;
	workspace?: string;
	started?: string;
	startedAt?: string;
	stored?: boolean;
	member?: string;
};

const eventFor = (
	path: string,
	state: Capacity & Partial<BillingState>,
	{ cookies = cookieJar(), workspace = 'ws_1', stored = false, member = 'active' }: Visit = {}
) => ({
	url: new URL(path, 'https://console.example'),
	cookies,
	request: new Request(new URL(path, 'https://console.example')),
	platform: undefined,
	depends: () => {},
	locals: {
		mode: 'live',
		member: { id: workspace, state: member },
		workspace: { features: { billing: true } },
		selfServe: { on: true, webdavEndpoint: null },
		api: { keys: { list: async () => ({ data: [], next_cursor: null }) } },
		apiFetch: async (apiPath: string) => {
			if (apiPath === '/billing/v1/first-put') return Response.json({ stored });
			return Response.json({
				plan: 'Pay as you go',
				checkout: false,
				checkout_unavailable: false,
				portal: false,
				options: [],
				pricing: { extra_per_gb: 0.01, tax_inclusive_regions: [], refund_window_days: 14 },
				terms: { revision: 'test' },
				actions: { cancel: false, withdraw: false, pending: false },
				usage: { stored_bytes: 0, stored_gb_month: 0, requests: 0 },
				...state
			});
		}
	}
});

async function billingPage(state: Capacity & Partial<BillingState>, query = '', visit?: Visit) {
	const event = eventFor(`/billing${query}`, state, visit);
	const data = await load(event as unknown as Parameters<typeof load>[0]);
	return render(Page, { props: { data, form: null } as unknown as PageProps }).body;
}

async function startPage(
	state: Capacity & Partial<BillingState>,
	query = '',
	form: unknown = null,
	visit?: Visit
) {
	const event = eventFor(`/start${query}`, state, visit);
	if (visit?.started) {
		const key = {
			id: 'key_1',
			name: 'First upload',
			created_at: visit.startedAt ?? '2026-12-01T10:00:00Z',
			grants: [{ bucket: visit.started, access: 'read_write' }]
		};
		Object.assign(event.locals.api.keys, {
			list: async () => ({ data: [key], next_cursor: null })
		});
	}
	const data = await startLoad(event as unknown as Parameters<typeof startLoad>[0]);
	const props = { data, form } as unknown as ComponentProps<typeof StartPage>;
	return render(StartPage, { props }).body;
}

const waiting = 'Storage access starts after your payment is confirmed.';
const paused = 'Paid storage capacity is paused.';

// The API answers `paused` for every plan that is not active, one still in Checkout included.
test.each([
	['checkout_pending', 'paused', waiting],
	['active', 'awaiting_payment', waiting],
	['canceled', 'paused', paused],
	['suspended', 'paused', paused],
	['active', 'paid', null]
] as const)('describes a %s plan with %s capacity', async (status, capacity_status, line) => {
	const body = await billingPage({ status, capacity_status });
	expect([waiting, paused].filter((text) => body.includes(text))).toEqual(line ? [line] : []);
});

test('does not say storage is paused while it confirms a payment', async () => {
	const body = await billingPage(
		{ status: 'checkout_pending', capacity_status: 'paused' },
		'?checkout=done'
	);
	expect(body).toContain('Confirming your payment.');
	expect(body).not.toContain('paused');
	expect(body).not.toContain('Paid storage is available.');
});

test.each([
	['checkout_pending', 'Waiting for your payment'],
	['suspended', 'Your storage capacity is paused']
])('explains a %s plan in Get started', async (status, title) => {
	const event = eventFor('/start', { status, capacity_status: 'paused' });
	const data = await startLoad(event as unknown as Parameters<typeof startLoad>[0]);
	expect(data).toMatchObject({ stage: 'billing', hold: { title } });
});

test('shows usage that was not measured as unavailable, not as zero', async () => {
	const state = { status: 'active', capacity_status: 'paid' } as const;
	const unmeasured = await billingPage({
		...state,
		usage: { stored_bytes: null, stored_gb_month: null, requests: null }
	});
	expect(unmeasured.match(/<dd>Unavailable<\/dd>/g)).toHaveLength(3);
	expect(await billingPage(state)).toContain('<dd>0 B</dd>');
});

const noCard = 'Paid storage is paused because your subscription has no card.';
const cardRemoved = {
	status: 'checkout_pending',
	capacity_status: 'paused',
	card_missing: true,
	portal: true
} as const;

const provision = actions.provision!;
const unconfirmed = 'Your payment is not confirmed yet.';

const unavailable = 'unavailable' as const;

async function postBucket(event: ReturnType<typeof eventFor>, bucket: string) {
	event.request = new Request(event.url, {
		method: 'POST',
		body: new URLSearchParams({ bucket })
	});
	return provision(event as unknown as Parameters<typeof provision>[0]);
}

async function blockedProvision(
	action: boolean | undefined | typeof unavailable,
	portal?: boolean,
	bucket = 'files-ab12cd',
	visit?: Visit
) {
	const event = eventFor(
		'/start',
		{
			...cardRemoved,
			card_missing: action === unavailable ? undefined : action,
			portal
		},
		visit
	);
	if (action === unavailable)
		event.locals.apiFetch = async () => new Response(null, { status: 503 });
	const result = await postBucket(event, bucket);
	if (!isActionFailure(result)) throw new Error('Expected provision to fail');
	expect(result.status).toBe(action === unavailable ? 503 : 409);
	expect(event.cookies.getAll().map(({ value }) => value.split(':')[1])).toContain(
		bucket.trim().toLowerCase()
	);
	if (action === true) expect(result.data).toMatchObject({ problem: { message: noCard } });
	else {
		expect(result.data).toMatchObject({
			problem: {
				message: action === unavailable ? 'Billing is temporarily unavailable.' : unconfirmed,
				hint: 'Reload this page in a moment.'
			}
		});
	}
	return result.data;
}

const paid = { status: 'active', capacity_status: 'paid' } as const;
const noPlan = { status: 'none', capacity_status: 'paused', plan: null } as const;
const choose = {
	...noPlan,
	checkout: true,
	options: [
		{
			id: 'payg',
			label: 'Storage',
			interval: 'month' as const,
			interval_count: 1,
			amount: 5,
			first_term_amount: null,
			minimum_monthly: 5,
			capacity_tb: null,
			downloads_tb: null,
			founders_spots_left: null
		}
	]
};

test.each([
	{ title: 'Your first file is stored', state: paid, stored: true },
	{ title: 'Checkout opens in a moment', state: noPlan },
	{ title: 'Checkout is taking longer', state: noPlan, query: '?waited=60' },
	{ title: 'Setting up your workspace', state: noPlan, member: 'setting_up' },
	{
		title: 'Setting up your workspace is taking longer',
		state: noPlan,
		member: 'setting_up',
		query: '?waited=60'
	},
	{ title: 'Choose your plan', state: choose },
	{ title: 'Confirming your payment.', state: noPlan, query: '?checkout=done' }
])(
	'reports blocked provisioning once alongside "$title"',
	async ({ title, state, query, ...options }) => {
		const form = await blockedProvision(true, true);
		const body = await startPage(state, query, form, options);
		expect(body).toContain(title);
		expect(body.match(/role="alert"/g) ?? []).toHaveLength(1);
		expect(body.match(/role="alert"[^]*?<\/div>/)?.[0]).toContain(
			'The bucket and key were not created.'
		);
		expect(body).not.toMatch(
			/Try again|Add a card|no card|Reload this page|Create bucket and key|\?\/portal/
		);
	}
);

test.each([true, false, undefined, unavailable] as const)(
	'offers a retry after billing recovers (action card_missing: %s)',
	async (actionMissing) => {
		const form = await blockedProvision(actionMissing);
		const body = await startPage(
			{ status: 'active', capacity_status: 'paid', card_missing: false },
			'',
			form
		);

		expect(body).not.toContain(noCard);
		expect(body).not.toContain(unconfirmed);
		expect(body).not.toContain('Billing is temporarily unavailable.');
		expect(body).not.toContain('Reload this page');
		expect(body.match(/role="alert"/g)).toHaveLength(1);
		expect(body).toMatch(/role="alert"[^]*?Try again\./);
		expect(body).toContain('value="files-ab12cd"');
		expect(body).toContain('Create bucket and key');
	}
);

test('restores the bucket on a new Get started visit after repeated portal trips', async () => {
	const cookies = cookieJar();
	const form = await blockedProvision(true, true, ' Team-Photos ', { cookies });
	const portal = billingActions.portal!;
	const url = 'https://billing.stripe.com/test';
	async function visitPortal(previous: unknown, returned: Capacity) {
		const held = await startPage(cardRemoved, '', previous, { cookies });
		expect(held).toContain('action="/billing?/portal"');
		const event = eventFor('/billing?/portal', cardRemoved, { cookies });
		event.request = new Request(event.url, { method: 'POST' });
		const apiFetch = vi.fn(async () => Response.json({ url }));
		event.locals.apiFetch = apiFetch;
		await expect(portal(event as unknown as Parameters<typeof portal>[0])).rejects.toMatchObject({
			status: 303,
			location: url
		});
		expect(apiFetch).toHaveBeenCalledExactlyOnceWith('/billing/v1/portal', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: '{}'
		});
		expect(await billingPage(returned, '', { cookies })).not.toContain('team-photos');
	}
	await visitPortal(form, cardRemoved);
	await visitPortal(null, paid);
	const body = await startPage(paid, '', null, { cookies });
	expect(body).toContain('value="team-photos"');
	expect(body).not.toContain('role="alert"');
});

test('keeps a short-lived bucket hint through Open Billing and prefers an explicit bucket', async ({
	onTestFinished
}) => {
	const now = Date.UTC(2026, 11, 5, 12);
	vi.useFakeTimers({ now, toFake: ['Date'] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const cookies = cookieJar();
	const form = await blockedProvision(true, false, 'team-photos', { cookies });
	expect(cookies.set).toHaveBeenCalledExactlyOnceWith(
		expect.stringMatching(/^__Host-/),
		`${now}:team-photos`,
		{ httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 1800 }
	);
	expect(await startPage({ ...cardRemoved, portal: false }, '', form, { cookies })).toContain(
		'href="/billing"'
	);
	await billingPage(paid, '', { cookies });
	const visit = (query = '') => startPage(paid, query, null, { cookies });
	expect(await visit('?bucket=explicit-name')).toContain('value="explicit-name"');
	expect(await visit('?bucket=Bad_Name')).toContain('value="team-photos"');
	const expiry = now + 30 * 60_000;
	vi.setSystemTime(expiry);
	expect(await visit()).toMatch(/value="files-[a-z0-9]{6}"/);
	const [name] = cookies.set.mock.calls[0]!;
	cookies.set(name, `${expiry}:bad_name`);
	expect(await visit()).toMatch(/value="files-[a-z0-9]{6}"/);
});

test.each([
	{ bucket: 'pending-choice', status: 409 },
	{ bucket: 'unavailable-choice', status: 503 }
])('recovers the first submitted bucket after a $status', async ({ bucket, status }) => {
	const cookies = cookieJar();
	const event = eventFor('/start', { ...cardRemoved, card_missing: false }, { cookies });
	if (status === 503) event.locals.apiFetch = async () => new Response(null, { status });
	expect(await postBucket(event, bucket)).toMatchObject({ status, data: { bucket } });
	expect(await startPage(paid, '', null, { cookies })).toContain(`value="${bucket}"`);
});

test('resumes the created key when its successful provision response is lost', async ({
	onTestFinished
}) => {
	const now = Date.UTC(2026, 11, 5, 12);
	vi.useFakeTimers({ now, toFake: ['Date'] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const cookies = cookieJar();
	await blockedProvision(true, false, 'stale-choice', { cookies });
	vi.advanceTimersByTime(1000);
	const createdAt = new Date(now + 1000).toISOString();
	const success = cookies.request();
	const event = eventFor('/start', paid, success);
	Object.assign(event.locals.api, { buckets: { create: async () => ({}) } });
	Object.assign(event.locals.api.keys, {
		create: async () => ({ id: 'key_2', secret_access_key: 'example' })
	});
	// The key exists, but the browser never receives the completion cookie.
	expect(await postBucket(event, 'created-bucket')).toMatchObject({
		created: { bucket: 'created-bucket' }
	});
	const page = await startPage(paid, '', null, {
		cookies,
		started: 'created-bucket',
		startedAt: createdAt
	});
	expect(page).toContain('value="created-bucket"');
	expect(page).toContain('You started with <strong>created-bucket</strong>');
});

test('orders submissions before a delayed session lookup', async ({ onTestFinished }) => {
	const now = Date.UTC(2026, 11, 5, 12);
	vi.useFakeTimers({ now, toFake: ['Date'] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const cookies = cookieJar(new Map([[SESSION_COOKIE, 'session']]));
	const csrf = 'csrf_test_0123456789';
	const session = () =>
		Response.json({
			user: { id: 'user_1', totp: false, passkeys: 0 },
			session: { id: 'session_1', step_at: new Date(now).toISOString(), level: 1 },
			workspaces: [{ id: 'ws_1', name: 'Example', role: 'owner', state: 'active' }],
			csrf,
			needs: null
		});
	const lookup = Promise.withResolvers<Response>();
	const fetch = vi.fn(async () => session()).mockImplementationOnce(() => lookup.promise);
	const config = {
		...readConfig({ CONSOLE_MODE: 'demo' }),
		mode: 'live' as const,
		assertionKey: new Uint8Array(32),
		liveBilling: true,
		selfServe: { on: true, turnstileSiteKey: null, webdavEndpoint: null },
		account: { fetch }
	};
	function submit(bucket: string) {
		const snapshot = cookies.request();
		const event = eventFor('/start?/provision', cardRemoved, snapshot);
		const apiFetch = event.locals.apiFetch;
		const body = new URLSearchParams({ bucket }).toString();
		const request = new Request(event.url, {
			method: 'POST',
			body,
			headers: {
				'content-type': 'application/x-www-form-urlencoded',
				'content-length': String(body.length),
				'x-kofra-csrf': csrf
			}
		});
		const response = handleLive(
			config,
			{
				...event,
				route: { id: '/(app)/start' },
				request,
				getClientAddress: () => '127.0.0.1'
			} as unknown as RequestEvent,
			async (handled) => {
				handled.locals.apiFetch = apiFetch;
				const result = await provision(handled as Parameters<typeof provision>[0]);
				if (!isActionFailure(result)) throw new Error('Expected provision to fail');
				return Response.json(result.data, { status: result.status });
			}
		);
		return { response, deliver: snapshot.deliver };
	}

	const first = submit('first-choice');
	expect(fetch).toHaveBeenCalledTimes(1);
	vi.advanceTimersByTime(10);
	const second = submit('second-choice');
	expect((await second.response).status).toBe(409);
	second.deliver();
	vi.advanceTimersByTime(10);
	lookup.resolve(session());
	expect((await first.response).status).toBe(409);
	first.deliver();
	expect(await startPage(paid, '', null, { cookies })).toContain('value="second-choice"');
});

test.for([
	{ bucket: 'gamma-pick', status: 409 },
	{ bucket: 'delta-pick', status: 503 }
])(
	'recovers $bucket after a $status and a separate Billing visit',
	async ({ bucket, status }, { onTestFinished }) => {
		vi.useFakeTimers({ now: Date.UTC(2026, 11, 5, 12), toFake: ['Date'] });
		onTestFinished(() => {
			vi.useRealTimers();
		});
		const visit = { cookies: cookieJar(), started: 'older-key-bucket' };
		await blockedProvision(true, false, 'alpha-pick', visit);
		expect(await startPage(paid, '', null, visit)).toContain('value="alpha-pick"');
		const pending = { ...cardRemoved, card_missing: false };
		const event = eventFor('/start', pending, visit);
		if (status === 503) event.locals.apiFetch = async () => new Response(null, { status });
		const result = await postBucket(event, ` ${bucket.toUpperCase()} `);
		if (!isActionFailure(result)) throw new Error('Expected provision to fail');
		expect(result.status).toBe(status);
		expect(await startPage(pending, '', result.data, visit)).toContain('href="/billing"');
		await billingPage(paid, '', visit);
		const body = await startPage(paid, '', null, visit);
		expect(body).toContain(`value="${bucket}"`);
		expect(body).not.toMatch(/alpha-pick|You started with|role="alert"/);
	}
);

test('keeps the last valid choice and only describes a key matching the displayed name', async () => {
	const visit = { cookies: cookieJar(), started: 'alpha-pick' };
	await blockedProvision(true, false, 'alpha-pick', visit);
	expect(await startPage(paid, '', null, visit)).toContain(
		'You started with <strong>alpha-pick</strong>'
	);
	const invalid = await postBucket(eventFor('/start', paid, visit), 'bad_name');
	if (!isActionFailure(invalid)) throw new Error('Expected invalid bucket');
	expect(invalid.status).toBe(400);
	const body = await startPage(paid, '', invalid.data, visit);
	expect(body).toContain('value="bad_name"');
	expect(body).not.toContain('You started with');
	await billingPage(paid, '', visit);
	const recovered = await startPage(paid, '', null, { cookies: visit.cookies });
	expect(recovered).toContain('value="alpha-pick"');
	expect(recovered).not.toContain('You started with');
});

test('keeps an edited default when a retry is interrupted during key creation', async () => {
	const cookies = cookieJar();
	const initial = await startPage(paid, '', null, { cookies });
	const generated = initial.match(/value="(files-[a-z0-9]{6})"/)?.[1];
	if (!generated) throw new Error('Expected a generated bucket name');
	await blockedProvision(true, false, generated, { cookies });
	const event = eventFor('/start', paid, { cookies });
	Object.assign(event.locals.api, { buckets: { create: async () => ({}) } });
	Object.assign(event.locals.api.keys, {
		create: async () => {
			throw new KofraError({
				type: 'test',
				title: 'Key limit',
				status: 409,
				code: 'key_limit_reached',
				detail: 'Key limit reached.',
				hint: '',
				docs_url: '',
				request_id: 'req_1',
				retryable: false
			});
		}
	});
	const edited = `${generated}-photos`;
	expect(await postBucket(event, edited)).toMatchObject({ status: 409 });
	await billingPage(paid, '', { cookies });
	expect(await startPage(paid, '', null, { cookies })).toContain(`value="${edited}"`);
});

test.for([
	{ scenario: 'newer blocked choice', newer: 'blocked' },
	{ scenario: 'newer successful choice', newer: 'created' },
	{ scenario: 'newer success with no setup cookie', newer: 'created', noSetup: true },
	{ scenario: 'newer blocked choice in the same millisecond', newer: 'blocked', sameTime: true },
	{
		scenario: 'newer blocked choice in the same millisecond, delivered last',
		newer: 'blocked',
		sameTime: true,
		deliverOldFirst: true
	},
	{ scenario: 'newer blocked choice after older success', older: 'created', newer: 'blocked' }
] satisfies {
	scenario: string;
	older?: 'created';
	newer: 'created' | 'blocked';
	noSetup?: boolean;
	sameTime?: boolean;
	deliverOldFirst?: boolean;
}[])(
	'keeps the $scenario',
	async (
		{ older = 'blocked' as const, newer, noSetup, sameTime, deliverOldFirst },
		{ onTestFinished }
	) => {
		vi.useFakeTimers({ now: Date.UTC(2026, 11, 5, 12), toFake: ['Date'] });
		onTestFinished(() => {
			vi.useRealTimers();
		});
		const cookies = cookieJar();
		if (!noSetup) await startPage(paid, '', null, { cookies });
		function provisionEvent(
			outcome: 'blocked' | 'created',
			snapshot: ReturnType<typeof cookies.request>
		) {
			const event = eventFor('/start', outcome === 'created' ? paid : cardRemoved, snapshot);
			Object.assign(event.locals.api, { buckets: { create: async () => ({}) } });
			Object.assign(event.locals.api.keys, {
				create: async () => ({ id: 'key_2', secret_access_key: 'example' })
			});
			return event;
		}

		const first = cookies.request();
		const slow = provisionEvent(older, first);
		const billing = slow.locals.apiFetch;
		const startedBilling = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		slow.locals.apiFetch = async (path) => {
			startedBilling.resolve();
			await release.promise;
			return billing(path);
		};
		const alpha = postBucket(slow, 'alpha');
		await startedBilling.promise;
		if (!sameTime) vi.advanceTimersByTime(10);

		const second = cookies.request();
		const beta = await postBucket(provisionEvent(newer, second), 'beta');
		expect(beta).toMatchObject(
			newer === 'created' ? { created: { bucket: 'beta' } } : { status: 409 }
		);
		if (!deliverOldFirst) second.deliver();
		release.resolve();
		expect(await alpha).toMatchObject(
			older === 'created' ? { created: { bucket: 'alpha' } } : { status: 409 }
		);
		first.deliver();
		if (deliverOldFirst) second.deliver();

		const started = newer === 'created' ? 'beta' : undefined;
		const visit = { cookies, started };
		const page = await startPage(paid, '', null, visit);
		expect(page).toContain('value="beta"');
		expect(page.includes('You started with')).toBe(newer === 'created');
		expect(cookies.getAll().some(({ value }) => value.endsWith(':alpha'))).toBe(false);
		expect(await startPage(paid, '?bucket=explicit-name', null, visit)).toContain(
			'value="explicit-name"'
		);
		if (newer === 'created') {
			expect(await startPage(paid, '', null, { cookies })).toMatch(/value="files-[a-z0-9]{6}"/);
		} else {
			expect(await startPage(paid, '?bucket=Bad_name', null, visit)).toContain('value="beta"');
		}
		if (older === 'created') {
			const olderKey = await startPage(paid, '', null, { cookies, started: 'alpha' });
			expect(olderKey).toContain('value="beta"');
			expect(olderKey).not.toContain('You started with');
			const resumed = await startPage(paid, '', null, {
				cookies,
				started: 'alpha',
				startedAt: '2026-12-05T12:00:00.020Z'
			});
			expect(resumed).toContain('value="alpha"');
			expect(resumed).toContain('You started with <strong>alpha</strong>');
		}
	}
);

test('a late initial setup load cannot erase a bucket chosen from the first reply', async () => {
	const cookies = cookieJar();
	const first = cookies.request();
	const second = cookies.request();
	await startPage(paid, '', null, first);
	await startPage(paid, '', null, second);
	first.deliver();
	const post = cookies.request();
	await blockedProvision(true, false, 'newer-choice', post);
	post.deliver();
	second.deliver();
	expect(await startPage(paid, '', null, { cookies })).toContain('value="newer-choice"');
});

test('retries each blocked bucket and clears only this workspace’s hint and alert on success', async () => {
	const cookies = cookieJar();
	const other = { cookies, workspace: 'ws_2' };
	const bucket = 'second-bucket';
	async function retry(name: string) {
		const form = await blockedProvision(true, true, name, { cookies });
		const body = await startPage(paid, '?bucket=older-bucket', form, { cookies });
		expect(body.match(/role="alert"/g)).toHaveLength(1);
		expect(body).toContain(`value="${name}"`);
		expect(body).not.toContain('older-bucket');
	}

	await retry('first-bucket');
	expect(await startPage(paid, '', null, other)).not.toContain('first-bucket');
	await blockedProvision(true, true, 'other-bucket', other);
	await retry(bucket);
	expect(await startPage(paid, '', null, { cookies })).toContain(`value="${bucket}"`);
	const event = eventFor('/start', paid, { cookies });
	const create = vi.fn(async () => ({ name: bucket }));
	Object.assign(event.locals.api, { buckets: { create } });
	Object.assign(event.locals.api.keys, {
		create: async () => ({
			id: 'key_1',
			name: 'First upload',
			grants: [{ bucket, access: 'read_write' }],
			secret_access_key: 'example',
			s3_endpoint: 'https://s3.example.test'
		})
	});
	const result = await postBucket(event, bucket);
	expect(create).toHaveBeenCalledExactlyOnceWith({ body: { name: bucket } });
	const body = await startPage(paid, '', result, { cookies });
	expect(body).toContain(`Upload your first file to ${bucket}`);
	expect(body).not.toMatch(/role="alert"|Try again|Add a card|Create bucket and key/);
	await billingPage(paid, '', { cookies });
	const returned = await startPage(paid, '', null, { cookies });
	expect(returned).not.toContain(bucket);
	expect(returned).toMatch(/value="files-[a-z0-9]{6}"/);
	expect(await startPage(paid, '', null, other)).toContain('value="other-bucket"');
});

const portals = [true, false, undefined];
test.each(portals)('keeps the initial hold informational (portal: %s)', async (portal) => {
	const body = await startPage({ ...cardRemoved, portal });
	expect(body).toContain(noCard);
	expect(body).not.toMatch(/role="alert"|role="status"/);
	expect(body.includes('?/portal')).toBe(Boolean(portal));
});

test.each(portals)(
	'uses the refreshed portal availability after a blocked POST (portal: %s)',
	async (portal) => {
		const form = await blockedProvision(true, !portal);
		const body = await startPage({ ...cardRemoved, portal }, '', form);
		expect(body.match(/role="alert"/g)).toHaveLength(1);
		expect(body.includes('Add a card in Stripe')).toBe(Boolean(portal));
		expect(body.includes('Open Billing')).toBe(!portal);
	}
);

for (const portal of portals) {
	test.each([
		{ actionMissing: true, loadMissing: true },
		{ actionMissing: false, loadMissing: true },
		{ actionMissing: true, loadMissing: false },
		{ actionMissing: true, loadMissing: undefined },
		{ actionMissing: unavailable, loadMissing: true }
	] as const)(
		`renders the current hold once (portal: ${portal}, card missing: $actionMissing → $loadMissing)`,
		async ({ actionMissing, loadMissing }) => {
			const form = await blockedProvision(actionMissing, portal);
			const body = await startPage({ ...cardRemoved, card_missing: loadMissing, portal }, '', form);

			expect(body.match(/role="alert"/g)).toHaveLength(1);
			expect(body.match(/role="alert"[^]*?<\/div>/)?.[0]).toContain(loadMissing ? noCard : waiting);
			expect(body.split(noCard).length - 1).toBe(loadMissing ? 1 : 0);
			expect(body.split(waiting).length - 1).toBe(loadMissing ? 0 : 1);
			expect(body).not.toContain(unconfirmed);
			expect(body).not.toContain('Billing is temporarily unavailable.');
			expect(body).not.toContain('Reload this page in a moment.');
			expect(body).not.toContain('Create bucket and key');
			if (loadMissing && portal) {
				expect(body).toMatch(
					/<form method="POST" action="\/billing\?\/portal"[^]*Add a card in Stripe/
				);
			} else {
				expect(body).toContain('<a href="/billing">Open Billing</a>');
				expect(body).not.toContain('?/portal');
			}
		}
	);
}

test('keeps an unrelated provision error alongside the current hold', async () => {
	const body = await startPage(cardRemoved, '', {
		bucket: 'files-ab12cd',
		problem: { message: 'Key limit reached.', hint: 'Revoke a key.', requestId: 'req_1' }
	});
	expect(body.match(/role="alert"[^]*?<\/div>/)?.[0]).toContain('Key limit reached.');
	expect(body).toContain('Revoke a key.');
	expect(body).toContain('req_1');
	expect(body).toContain(noCard);
	expect(body).toContain('Add a card in Stripe');
});

test.each(['', '?checkout=done'])('asks for a card when it was removed (%s)', async (query) => {
	const billing = await billingPage(cardRemoved, query);
	expect(billing).toContain(noCard);
	expect(billing).toContain('Card missing');
	expect(billing).toMatch(/<form method="POST" action="\?\/portal"[^]*Add a card in Stripe/);

	const start = await startPage(cardRemoved, query);
	expect(start).toContain('Add a card to your plan');
	expect(start).toMatch(/<form method="POST" action="\/billing\?\/portal"[^]*Add a card in Stripe/);

	for (const body of [billing, start]) {
		expect(body).not.toContain(waiting);
		expect(body).not.toContain('Confirming your payment.');
	}
});

test('sends a customer without a card to support when the portal is unavailable', async () => {
	const state = { ...cardRemoved, portal: false };
	const billing = await billingPage(state);
	expect(billing).toContain(noCard);
	expect(billing).toContain('Contact Kofra support');
	expect(billing).not.toContain('action="?/portal"');
	const start = await startPage(state);
	expect(start).toContain('Add a card to your plan');
	expect(start).toContain('<a href="/billing">Open Billing</a>');
	expect(start).not.toContain('?/portal');
});

test.each([false, undefined])(
	'does not ask for a card during the first Checkout (card_missing: %s)',
	async (card_missing) => {
		const state = { ...cardRemoved, card_missing };
		const billing = await billingPage(state);
		expect(billing).toContain(waiting);
		expect(billing).toContain('Manage payment details');
		const start = await startPage(state);
		expect(start).toContain('Waiting for your payment');
		for (const body of [billing, start]) expect(body).not.toContain('Add a card');
	}
);
