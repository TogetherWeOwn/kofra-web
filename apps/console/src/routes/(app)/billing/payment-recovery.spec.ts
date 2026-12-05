import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import Page from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: () => '/billing/terms' }));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'test-csrf' } } }));

function renderBilling(status: string, capacity: 'paid' | 'paused', portal: boolean) {
	const props = {
		data: {
			live: {
				plan: 'Pay as you go',
				status,
				capacity_status: capacity,
				portal,
				checkout: false,
				checkout_unavailable: false,
				actions: { cancel: false, withdraw: false, pending: false }
			},
			usageLabels: { storage: '0 B', storageMonth: '0 GB', requests: '0' }
		}
	} as PageProps;

	return render(Page, { props }).body;
}

test.each([
	['past_due', 'paid', false],
	['past_due', 'paused', true],
	['unpaid', 'paused', true]
] as const)('guides %s owners to payment recovery with %s capacity', (status, capacity, paused) => {
	const body = renderBilling(status, capacity, true);

	expect(body).toContain('Payment overdue');
	expect(body).toContain('review your overdue invoices');
	expect(body.includes('Uploads are paused.')).toBe(paused);
	expect(body).toContain('<form method="POST" action="?/portal"');
	expect(body).toContain('name="_csrf" value="test-csrf"');
	expect(body).toContain('aria-describedby="payment-help"');
	expect(body).toContain('Open Stripe payment portal');
});

test('offers support when overdue payment recovery is unavailable', () => {
	const body = renderBilling('unpaid', 'paused', false);

	expect(body).toContain('Contact Kofra support');
	expect(body).toContain('href="https://kofra.app/support"');
	expect(body).not.toContain('action="?/portal"');
});

test('an active subscription uses the regular payment action', () => {
	const body = renderBilling('active', 'paid', true);

	expect(body).toContain('Manage payment details');
	expect(body).not.toContain('Payment overdue');
	expect(body).not.toContain('payment-help');
});
