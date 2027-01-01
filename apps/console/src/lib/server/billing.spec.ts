import { describe, expect, it, vi } from 'vitest';
import { forwardStripeWebhook, getBilling, openBilling } from './billing.js';
import { readConfig } from './config.js';

describe('live billing transport', () => {
	it('only enables billing on an explicitly enabled live console', () => {
		const upstream = { fetch: vi.fn() };
		const settings = {
			CONSOLE_DATA: 'live',
			ACCOUNT: upstream,
			API: upstream,
			ASSERTION_KEY: 'a'.repeat(64)
		};
		expect(readConfig(settings).liveBilling).toBe(false);
		expect(readConfig({ ...settings, BILLING_ENABLED: 'false' }).liveBilling).toBe(false);
		expect(readConfig({ ...settings, BILLING_ENABLED: 'true' }).liveBilling).toBe(true);
		expect(readConfig({ CONSOLE_DATA: 'demo', BILLING_ENABLED: 'true' }).liveBilling).toBeFalsy();
	});

	it('uses the private billing endpoints and sends the plan key', async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(Response.json({ status: 'none' }))
			.mockResolvedValueOnce(Response.json({ url: 'https://checkout.stripe.com/test' }));
		expect(await getBilling(fetch)).toEqual({ status: 'none' });
		const selection = {
			plan: 'block_10_annual',
			auto_renew_consent: true,
			terms_revision: 'a'.repeat(64),
			start_now: false,
			tax_region: 'UK' as const
		};
		expect(await openBilling(fetch, 'checkout', selection)).toBe(
			'https://checkout.stripe.com/test'
		);
		expect(fetch.mock.calls[0]?.[0]).toBe('/billing/v1/state');
		expect(fetch.mock.calls[1]).toEqual([
			'/billing/v1/checkout',
			expect.objectContaining({ method: 'POST', body: JSON.stringify(selection) })
		]);
	});

	it('refuses a Stripe URL for the wrong hosted product', async () => {
		const fetch = async () => Response.json({ url: 'https://checkout.stripe.com/test' });
		await expect(openBilling(fetch, 'portal')).rejects.toMatchObject({ status: 502 });
	});

	it('keeps capacity paused when the subscription is missing its card', async () => {
		const state = { status: 'checkout_pending', capacity_status: 'paused', card_missing: true };
		const fetch = async () => Response.json(state);

		await expect(getBilling(fetch)).resolves.toEqual(state);
	});

	it('keeps the failed billing response reference and omits it on a network failure', async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(null, { status: 503, headers: { 'cf-ray': 'd1a291ca0074d12f-FRA' } })
			)
			.mockRejectedValueOnce(new Error('Network failed'));
		await expect(getBilling(fetch)).rejects.toMatchObject({
			status: 503,
			requestId: 'd1a291ca0074d12f-FRA'
		});
		await expect(getBilling(fetch)).rejects.toMatchObject({ status: 503, requestId: undefined });
	});

	it('reads Checkout status without sending its deadline through the service binding', async () => {
		const fetch = vi.fn(async (_path: string, init?: RequestInit) => {
			if (init?.signal)
				throw new DOMException('Signal serialization is unavailable.', 'DataCloneError');
			return Response.json({ capacity_status: 'paid' });
		});
		const deadline = new AbortController();
		await expect(getBilling(fetch, deadline.signal)).resolves.toEqual({ capacity_status: 'paid' });
		expect(fetch).toHaveBeenCalledExactlyOnceWith('/billing/v1/state', undefined);
	});

	it('stops waiting for Checkout status when its deadline expires during body parsing', async () => {
		const body = Promise.withResolvers<string>();
		const parse = vi.fn(() => body.promise);
		const fetch = vi.fn(async () => ({ ok: true, json: parse }) as unknown as Response);
		const deadline = new AbortController();
		const result = expect(getBilling(fetch, deadline.signal)).rejects.toMatchObject({
			status: 503
		});
		await Promise.resolve();
		expect(parse).toHaveBeenCalledOnce();
		deadline.abort();
		await result;
		body.reject(new Error('Read failed'));
	});

	it('skips the status request if its deadline has already expired', async () => {
		const fetch = vi.fn();
		await expect(getBilling(fetch, AbortSignal.abort())).rejects.toMatchObject({ status: 503 });
		expect(fetch).not.toHaveBeenCalled();
	});
});

describe('Stripe webhook forwarding', () => {
	const ingress = 'https://console.example.com/webhooks/stripe';
	const payload = '{\n  "id": "evt_fixture"\n}\n';

	it('forwards exact bytes and the signature alone, using the fixed binding path', async () => {
		const fetch = vi.fn(async (request: Request) => {
			expect(new URL(request.url).pathname).toBe('/billing/v1/webhook');
			expect(new URL(request.url).search).toBe('');
			expect([...request.headers]).toEqual([['stripe-signature', 't=12,v1=fixture']]);
			expect(await request.text()).toBe(payload);
			return new Response(null, { status: 204 });
		});
		const response = await forwardStripeWebhook(
			{ fetch },
			new Request(`${ingress}?ignored=true`, {
				method: 'POST',
				headers: { 'Stripe-Signature': 't=12,v1=fixture', Cookie: 'ignored=true' },
				body: payload
			})
		);
		expect(response.status).toBe(204);
		expect(fetch).toHaveBeenCalledOnce();
	});

	it('refuses unsigned and oversized requests before using the binding', async () => {
		const api = { fetch: vi.fn() };
		expect((await forwardStripeWebhook(api, new Request(ingress))).status).toBe(405);
		const request = (headers: Record<string, string>) =>
			new Request(ingress, { method: 'POST', headers, body: payload });
		expect((await forwardStripeWebhook(api, request({}))).status).toBe(400);
		expect(
			(
				await forwardStripeWebhook(
					api,
					request({ 'Stripe-Signature': 'fixture', 'Content-Length': '2000000' })
				)
			).status
		).toBe(413);
		expect(api.fetch).not.toHaveBeenCalled();
	});

	it('refuses oversized bodies with missing or understated lengths before forwarding', async () => {
		const api = { fetch: vi.fn() };
		for (const declared of [null, '256']) {
			const headers = new Headers({ 'Stripe-Signature': 'fixture' });
			if (declared) headers.set('Content-Length', declared);
			const request = new Request(ingress, {
				method: 'POST',
				headers,
				body: new Uint8Array(1024 * 1024 + 1)
			});
			expect((await forwardStripeWebhook(api, request)).status).toBe(413);
		}
		expect(api.fetch).not.toHaveBeenCalled();
	});
});
