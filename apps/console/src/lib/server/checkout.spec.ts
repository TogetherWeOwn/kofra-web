import { describe, expect, it } from 'vitest';
import type { BillingState } from './billing.js';
import { checkoutReturnState, dollars, labelPlan, liveAction, readCheckout } from './checkout.js';

const form = (fields: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};
const ok = {
	plan: 'storage',
	terms_revision: 'a'.repeat(64),
	tax_region: 'EU',
	renewal: 'yes'
};

describe('readCheckout', () => {
	it('reads the selection the API expects', () => {
		expect(readCheckout(form({ ...ok, start_now: 'yes' }))).toEqual({
			plan: 'storage',
			terms_revision: 'a'.repeat(64),
			tax_region: 'EU',
			auto_renew_consent: true,
			start_now: true
		});
		expect(readCheckout(form(ok))?.start_now).toBe(false);
	});

	it.each([
		['no renewal consent', { ...ok, renewal: '' }],
		['an unknown region', { ...ok, tax_region: 'US' }],
		['a malformed revision', { ...ok, terms_revision: 'abc' }],
		['no plan', { ...ok, plan: '' }],
		['a long plan', { ...ok, plan: 'p'.repeat(41) }]
	])('refuses %s', (_, fields) => {
		expect(readCheckout(form(fields))).toBeNull();
	});
});

describe('hosted billing redirects', () => {
	it.each([
		['checkout', 'https://checkout.stripe.com/test'],
		['portal', 'https://billing.stripe.com/test']
	] as const)('redirects to Stripe-hosted %s', async (operation, url) => {
		const apiFetch = async () => Response.json({ url });
		await expect(liveAction({ apiFetch }, operation)).rejects.toMatchObject({
			status: 303,
			location: url
		});
	});

	it('restores plan and region after a failed handoff without restoring consent', async () => {
		const apiFetch = async () => new Response(null, { status: 503 });
		const selection = readCheckout(form({ ...ok, start_now: 'yes' }));

		const failure = await liveAction({ apiFetch }, 'checkout', selection!);
		expect(failure).toMatchObject({
			status: 503,
			data: {
				problem: { hint: 'Review your choices and confirm renewal to try again.' }
			}
		});
		expect(failure.data.checkoutRetry).toEqual({ plan: 'storage', region: 'EU' });
	});

	it('leaves the billing status guidance for conflicts and portal failures', async () => {
		const apiFetch = async () => new Response(null, { status: 409 });
		const selection = readCheckout(form(ok));
		const conflict = await liveAction({ apiFetch }, 'checkout', selection!);
		expect(conflict).toMatchObject({
			status: 409,
			data: {
				checkoutRetry: { plan: 'storage', region: 'EU' },
				problem: { hint: 'Check your billing status and try again.' }
			}
		});
		const portalFailure = await liveAction({ apiFetch }, 'portal');
		expect(portalFailure.data.checkoutRetry).toBeUndefined();
		expect(portalFailure.data.problem.hint).toBe('Check your billing status and try again.');
	});
});

describe('checkout return state', () => {
	it.each([
		['none', 'awaiting_payment', 'pending'],
		['checkout_pending', 'awaiting_payment', 'pending'],
		['active', 'awaiting_payment', 'pending'],
		['active', 'paid', 'paid'],
		['past_due', 'paid', 'paid'],
		['past_due', 'paused', 'failed'],
		['unpaid', 'paused', 'failed'],
		['canceled', 'awaiting_payment', 'failed'],
		['suspended', 'paused', 'failed']
	] as const)('maps %s with %s capacity to %s', (status, capacity_status, expected) => {
		const billing = { status, capacity_status } satisfies Pick<
			BillingState,
			'status' | 'capacity_status'
		>;
		expect(checkoutReturnState(billing)).toBe(expected);
	});
});

describe('prices on the checkout form', () => {
	it('keeps the catalogue precision for sub-cent rates and cents elsewhere', () => {
		expect(dollars.format(0.001)).toBe('$0.001');
		expect(dollars.format(0.01)).toBe('$0.01');
		expect(dollars.format(6)).toBe('$6.00');
	});

	it('labels annual and two-year plans by their interval', () => {
		const plan = {
			id: 'capacity',
			label: 'Capacity',
			amount: 600,
			first_term_amount: null,
			minimum_monthly: null,
			founders_spots_left: null,
			interval: 'year' as const,
			interval_count: 1,
			capacity_tb: 10,
			downloads_tb: 30
		};
		expect(labelPlan(plan).displayLabel).toBe('Capacity — $600.00 per year');
		expect(labelPlan({ ...plan, interval_count: 2 }).displayLabel).toBe(
			'Capacity — $600.00 per 2 years'
		);
	});
});
