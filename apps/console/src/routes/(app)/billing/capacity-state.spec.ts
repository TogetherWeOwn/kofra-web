import { isActionFailure } from '@sveltejs/kit';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import type { BillingState } from '#lib/server/billing.js';
import { actions, load as startLoad } from '../start/+page.server.js';
import StartPage from '../start/+page.svelte';
import { load } from './+page.server.js';
import Page from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: {} } }));

type Capacity = Pick<BillingState, 'status' | 'capacity_status' | 'card_missing'>;

const eventFor = (path: string, state: Capacity & Partial<BillingState>) => ({
	url: new URL(path, 'https://console.example'),
	cookies: { get: () => undefined },
	request: new Request('https://console.example'),
	platform: undefined,
	depends: () => {},
	locals: {
		mode: 'live',
		member: { id: 'ws_1', state: 'active' },
		workspace: { features: { billing: true } },
		selfServe: { on: true, webdavEndpoint: null },
		api: { keys: { list: async () => ({ data: [], next_cursor: null }) } },
		apiFetch: async (apiPath: string) => {
			if (apiPath === '/billing/v1/first-put') return Response.json({ stored: false });
			return Response.json({
				plan: 'Pay as you go',
				checkout: false,
				checkout_unavailable: false,
				portal: false,
				options: [],
				pricing: { extra_per_gb: 0.01 },
				actions: { cancel: false, withdraw: false, pending: false },
				usage: { stored_bytes: 0, stored_gb_month: 0, requests: 0 },
				...state
			});
		}
	}
});

async function billingPage(state: Capacity & Partial<BillingState>, query = '') {
	const event = eventFor(`/billing${query}`, state);
	const data = await load(event as unknown as Parameters<typeof load>[0]);
	return render(Page, { props: { data, form: null } as unknown as PageProps }).body;
}

async function startPage(
	state: Capacity & Partial<BillingState>,
	query = '',
	form: unknown = null
) {
	const event = eventFor(`/start${query}`, state);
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

async function blockedProvision(
	action: boolean | undefined | typeof unavailable,
	portal?: boolean
) {
	const event = eventFor('/start', {
		...cardRemoved,
		card_missing: action === unavailable ? undefined : action,
		portal
	});
	if (action === unavailable)
		event.locals.apiFetch = async () => new Response(null, { status: 503 });
	event.request = new Request(event.url, {
		method: 'POST',
		body: new URLSearchParams({ bucket: 'files-ab12cd' })
	});
	const result = await provision(event as unknown as Parameters<typeof provision>[0]);
	if (!isActionFailure(result)) throw new Error('Expected provision to fail');
	expect(result.status).toBe(action === unavailable ? 503 : 409);
	if (action === true) expect(result.data).toMatchObject({ problem: { message: noCard } });
	else
		expect(result.data).toMatchObject({
			problem: {
				message: action === unavailable ? 'Billing is temporarily unavailable.' : unconfirmed,
				hint: 'Reload this page in a moment.'
			}
		});
	return result.data;
}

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
		expect(body).toMatch(/role="alert"[^]*?Try again\./);
		expect(body).toContain('value="files-ab12cd"');
		expect(body).toContain('Create bucket and key');
	}
);

for (const portal of [true, false, undefined]) {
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
