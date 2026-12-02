import { error, fail, redirect } from '@sveltejs/kit';
import {
	BillingError,
	type BillingState,
	type CheckoutSelection,
	getBilling,
	openBilling,
	requestBillingAction
} from '#lib/server/billing.js';
import { loadFailed } from '#lib/server/api.js';
import { bytes, count, date } from '#lib/format.js';
import { createCheckoutSession, createPortalSession, StripeError } from '#lib/server/stripe.js';
import type { Actions, PageServerLoad } from './$types';

const noBilling = (locals: App.Locals) => {
	if (!locals.workspace.features.billing)
		error(404, { message: 'There is no billing for this workspace.' });
};

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function labelPlan(plan: BillingState['options'][number]) {
	const period =
		plan.interval_count === 1 ? plan.interval : `${plan.interval_count} ${plan.interval}s`;
	const unit = plan.capacity_tb ? period : `TB per ${period}`;
	const firstTerm =
		plan.first_term_amount === null
			? ''
			: ` (${dollars.format(plan.first_term_amount)} for the first term)`;
	const spots = plan.founders_spots_left;
	const founders =
		spots === null
			? ''
			: spots === 0
				? ' · Founders sold out'
				: ` · ${count(spots)} Founders ${spots === 1 ? 'spot' : 'spots'} before Checkout holds`;
	return {
		...plan,
		minimumPrice: plan.minimum_monthly === null ? null : dollars.format(plan.minimum_monthly),
		displayLabel: `${plan.label} — ${dollars.format(plan.amount)} per ${unit}${firstTerm}${founders}`
	};
}

export const load: PageServerLoad = async ({ locals, url }) => {
	noBilling(locals);
	const b = locals.billing;
	const checkout = url.searchParams.get('checkout');
	const crumbs = [{ label: 'Billing' }];
	if (locals.mode === 'live') {
		try {
			const live = await getBilling(locals.apiFetch!);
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
				checkout,
				crumbs
			};
		} catch (err) {
			if (!(err instanceof BillingError)) throw err;
			error(err.status === 404 ? 404 : 503, {
				message: 'Billing is temporarily unavailable.',
				requestId: err.requestId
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

function stripeFailed(err: unknown) {
	if (!(err instanceof StripeError)) throw err;
	console.error('billing: payment provider refused the request', err.status);
	return fail(502, {
		problem: { message: 'The payment page could not be opened.', hint: 'Try again in a minute.' }
	});
}

async function liveAction(
	locals: App.Locals,
	operation: 'checkout' | 'portal',
	selection?: CheckoutSelection
) {
	let target: string;
	try {
		target = await openBilling(locals.apiFetch!, operation, selection);
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		return fail(err.status === 409 ? 409 : 503, {
			problem: {
				message:
					err.status === 409
						? 'A plan or checkout is already in progress for this workspace.'
						: 'The payment page could not be opened.',
				hint: 'Check your billing status and try again.',
				requestId: err.requestId
			}
		});
	}
	redirect(303, target);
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
	checkout: async ({ locals, url, request }) => {
		noBilling(locals);
		if (locals.mode === 'live') {
			const fields = await request.formData();
			const plan = fields.get('plan');
			const revision = fields.get('terms_revision');
			const region = fields.get('tax_region');
			if (
				typeof plan !== 'string' ||
				!plan.length ||
				plan.length > 40 ||
				typeof revision !== 'string' ||
				!/^[0-9a-f]{64}$/.test(revision) ||
				typeof region !== 'string' ||
				!['EU', 'UK', 'other'].includes(region) ||
				fields.get('renewal') !== 'yes'
			)
				return fail(400, {
					problem: { message: 'Choose a plan and confirm renewal before continuing.' }
				});
			return liveAction(locals, 'checkout', {
				plan,
				terms_revision: revision,
				tax_region: region,
				auto_renew_consent: true,
				start_now: fields.get('start_now') === 'yes'
			});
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
			return stripeFailed(err);
		}
		redirect(303, target);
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
			return stripeFailed(err);
		}
		redirect(303, target);
	}
};
