import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import type { BillingState } from '#lib/server/billing.js';
import { load as startLoad } from '../start/+page.server.js';
import { load } from './+page.server.js';
import Page from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: {} } }));

type Capacity = Pick<BillingState, 'status' | 'capacity_status'>;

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
		apiFetch: async () =>
			Response.json({
				plan: 'Pay as you go',
				checkout: false,
				checkout_unavailable: false,
				portal: false,
				options: [],
				pricing: { extra_per_gb: 0.01 },
				actions: { cancel: false, withdraw: false, pending: false },
				usage: { stored_bytes: 0, stored_gb_month: 0, requests: 0 },
				...state
			})
	}
});

async function billingPage(state: Capacity & Partial<BillingState>, query = '') {
	const event = eventFor(`/billing${query}`, state);
	const data = await load(event as unknown as Parameters<typeof load>[0]);
	return render(Page, { props: { data, form: null } as unknown as PageProps }).body;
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
