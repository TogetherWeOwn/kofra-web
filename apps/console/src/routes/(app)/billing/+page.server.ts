import { error, fail, redirect } from '@sveltejs/kit';
import { BillingError, getBilling, requestBillingAction } from '#lib/server/billing.js';
import {
	checkoutRetry,
	checkoutReturnState,
	dollars,
	labelPlan,
	liveAction,
	readCheckout
} from '#lib/server/checkout.js';
import { chosenPlan, startMarked } from '#lib/server/self-serve.js';
import { loadFailed } from '#lib/server/api.js';
import { bytes, count, date } from '#lib/format.js';
import { createCheckoutSession, createPortalSession, StripeError } from '#lib/server/stripe.js';
import type { Actions, PageServerLoad } from './$types';

const noBilling = (locals: App.Locals) => {
	if (!locals.workspace.features.billing)
		error(404, { message: 'There is no billing for this workspace.' });
};

export const load: PageServerLoad = async ({ locals, url, cookies, depends }) => {
	noBilling(locals);
	const b = locals.billing;
	const checkout = url.searchParams.get('checkout');
	// Checkout returns here; the self-serve path continues on /start (first bucket and key).
	if (
		(checkout === 'done' || checkout === 'cancelled') &&
		locals.selfServe?.on &&
		(startMarked(cookies) || chosenPlan(cookies))
	)
		redirect(303, `/start?${new URLSearchParams({ checkout })}`);
	const crumbs = [{ label: 'Billing' }];
	if (locals.mode === 'live') {
		const returned = checkout === 'done';
		if (returned) depends('console:billing');
		const retry = checkoutRetry(cookies, locals);
		try {
			const live = await getBilling(
				locals.apiFetch!,
				returned ? AbortSignal.timeout(5000) : undefined
			);
			const { stored_bytes, stored_gb_month, requests } = live.usage;
			return {
				live: { ...live, options: live.options.map(labelPlan) },
				endsOn: live.actions.ends_at
					? date(new Date(live.actions.ends_at * 1000).toISOString())
					: null,
				usageLabels: {
					storage: stored_bytes === null ? 'Unavailable' : bytes(stored_bytes),
					storageMonth: stored_gb_month === null ? 'Unavailable' : `${count(stored_gb_month)} GB`,
					requests: requests === null ? 'Unavailable' : count(requests)
				},
				extraDownloadPrice: dollars.format(live.pricing.extra_per_gb),
				preferredPlan: retry?.plan ?? live.preferred_plan,
				region: retry?.region,
				checkout,
				checkoutReturn: returned ? checkoutReturnState(live) : null,
				crumbs
			} as const;
		} catch (err) {
			if (!(err instanceof BillingError)) throw err;
			if (returned && err.status !== 404) return { checkoutReturn: 'unavailable' as const, crumbs };
			error(err.status === 404 ? 404 : 503, {
				message: 'Billing is temporarily unavailable.',
				requestId: err.requestId,
				checkoutRecovery: err.status !== 404 && retry ? 'billing' : undefined
			});
		}
	}
	try {
		const account = await locals.api.account.get();
		return {
			limits: account.limits,
			billing: {
				enabled: b.enabled,
				reason: b.reason,
				portal: locals.mode === 'demo' && b.enabled && b.portalCustomer !== null
			},
			checkout,
			crumbs
		};
	} catch (err) {
		loadFailed(err);
	}
};

function unavailable(message: string) {
	return fail(503, { problem: { message, hint: 'Billing opens with the first release.' } });
}

function stripeFailed(err: unknown, requestId: string | undefined) {
	if (!(err instanceof StripeError)) throw err;
	console.error({ event: 'payment_provider_refused', requestId, status: err.status });
	return fail(502, {
		problem: { message: 'The payment page could not be opened.', hint: 'Try again in a minute.' }
	});
}

async function customerAction(locals: App.Locals, action: 'cancel' | 'withdraw') {
	noBilling(locals);
	if (locals.mode !== 'live' || !locals.apiFetch)
		error(404, { message: 'Billing is unavailable.' });
	try {
		await requestBillingAction(locals.apiFetch, action);
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		return fail(err.status === 409 ? 409 : 503, {
			problem: { message: 'The request could not be recorded.', requestId: err.requestId }
		});
	}
	return { received: action };
}

export const actions: Actions = {
	cancel: ({ locals }) => customerAction(locals, 'cancel'),
	withdraw: ({ locals }) => customerAction(locals, 'withdraw'),
	checkout: async ({ locals, url, request, cookies }) => {
		noBilling(locals);
		if (locals.mode === 'live') {
			const selection = readCheckout(await request.formData());
			if (!selection)
				return fail(400, {
					problem: { message: 'Choose a plan and confirm renewal before continuing.' }
				});
			return liveAction(locals, 'checkout', selection, cookies);
		}
		const b = locals.billing;
		if (!b.enabled || !b.secretKey || !b.priceId)
			return unavailable(b.reason ?? 'Billing is not connected yet.');
		let target: string;
		try {
			target = (
				await createCheckoutSession(
					{
						priceId: b.priceId,
						successUrl: `${url.origin}/billing?checkout=done`,
						cancelUrl: `${url.origin}/billing?checkout=cancelled`,
						clientReference: (await locals.api.account.get()).id
					},
					{ key: b.secretKey, idempotencyKey: crypto.randomUUID() }
				)
			).url;
		} catch (err) {
			return stripeFailed(err, locals.requestId);
		}
		redirect(303, target, { external: ['https://checkout.stripe.com'] });
	},
	portal: async ({ locals, url }) => {
		noBilling(locals);
		if (locals.mode === 'live') return liveAction(locals, 'portal');
		const b = locals.billing;
		// One configured test customer serves the demo only; a live workspace's billing
		// account comes with the billing integration.
		if (locals.mode !== 'demo') return unavailable('Billing is not connected yet.');
		if (!b.enabled || !b.secretKey) return unavailable(b.reason ?? 'Billing is not connected yet.');
		if (!b.portalCustomer) return unavailable('There is no billing account to manage yet.');
		let target: string;
		try {
			target = (
				await createPortalSession(
					{ customer: b.portalCustomer, returnUrl: `${url.origin}/billing` },
					{ key: b.secretKey }
				)
			).url;
		} catch (err) {
			return stripeFailed(err, locals.requestId);
		}
		redirect(303, target, { external: ['https://billing.stripe.com'] });
	}
};
