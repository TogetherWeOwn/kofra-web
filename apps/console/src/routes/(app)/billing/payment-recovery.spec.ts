import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import type { LogEvent } from '../../../../../../packages/worker-observability/log-event.js';
import { actions } from './+page.server.js';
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

test('logs a refused payment without the message from the provider', async () => {
	const { message, ...logged } = {
		event: 'payment_provider_refused',
		requestId: 'req_synthetic',
		status: 400,
		// @ts-expect-error A provider message can carry customer data, so the type must refuse it.
		message: 'No such customer: person@example.invalid'
	} satisfies LogEvent;
	const typedWithMessage = { ...logged, message };
	// @ts-expect-error A typed variable carrying a provider message must not satisfy LogEvent.
	const refusedVariable: LogEvent = typedWithMessage;
	const extra = { message };
	// @ts-expect-error Spreading a provider message into a log object must not satisfy LogEvent.
	const refusedSpread: LogEvent = { ...logged, ...extra };
	const typedWithCrossVariant = { ...logged, reason: message };
	// @ts-expect-error A billing event variable carrying another variant's field must not satisfy LogEvent.
	const refusedCrossVariant: LogEvent = typedWithCrossVariant;
	void [refusedVariable, refusedSpread, refusedCrossVariant];
	vi.spyOn(globalThis, 'fetch').mockResolvedValue(
		Response.json({ error: { message } }, { status: logged.status })
	);
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	try {
		await actions.portal!({
			locals: {
				mode: 'demo',
				requestId: logged.requestId,
				workspace: { features: { billing: true } },
				billing: {
					enabled: true,
					secretKey: 'sk_test_' + 'a1B2c3D4e5F6g7H8',
					portalCustomer: 'cus_synthetic'
				}
			},
			url: new URL('https://console.example/billing')
		} as never);
		expect(log).toHaveBeenCalledExactlyOnceWith(logged);
	} finally {
		vi.restoreAllMocks();
	}
});
