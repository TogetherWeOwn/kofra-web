// Plan labels, the checkout form's fields and the hosted Checkout redirect, shared by Billing
// and the self-serve /start page so both send exactly the same selection to the API.
import { fail, redirect } from '@sveltejs/kit';
import { count } from '#lib/format.js';
import { BillingError, type BillingState, type CheckoutSelection, openBilling } from './billing.js';

/** US dollars with cents, and more digits when the catalogue has them ($0.001 stays $0.001). */
export const dollars = new Intl.NumberFormat('en-US', {
	style: 'currency',
	currency: 'USD',
	maximumFractionDigits: 6
});

export type LabelledPlan = ReturnType<typeof labelPlan>;

export function checkoutReturnState({
	capacity_status,
	status
}: Pick<BillingState, 'capacity_status' | 'status'>) {
	if (capacity_status === 'paid') return 'paid';
	if (['past_due', 'unpaid', 'canceled', 'suspended'].includes(status)) return 'failed';
	return 'pending';
}

export function labelPlan(plan: BillingState['options'][number]) {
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

/** The checkout form's selection, or null if a field is missing or malformed. */
export function readCheckout(fields: FormData): CheckoutSelection | null {
	const plan = fields.get('plan');
	const revision = fields.get('terms_revision');
	const region = fields.get('tax_region');
	if (
		typeof plan !== 'string' ||
		!plan.length ||
		plan.length > 40 ||
		typeof revision !== 'string' ||
		!/^[0-9a-f]{64}$/.test(revision) ||
		(region !== 'EU' && region !== 'UK' && region !== 'other') ||
		fields.get('renewal') !== 'yes'
	)
		return null;
	return {
		plan,
		terms_revision: revision,
		tax_region: region,
		auto_renew_consent: true,
		start_now: fields.get('start_now') === 'yes'
	};
}

/** Opens hosted Checkout or the Customer Portal and redirects there; a failure is shown. */
export async function liveAction(
	locals: Pick<App.Locals, 'apiFetch'>,
	operation: 'checkout' | 'portal',
	selection?: CheckoutSelection
) {
	let target: string;
	try {
		target = await openBilling(locals.apiFetch!, operation, selection);
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		return fail(err.status === 409 ? 409 : 503, {
			// Restore choices on retry, with consent left for the next submission.
			checkoutRetry: selection && { plan: selection.plan, region: selection.tax_region },
			problem: {
				message:
					err.status === 409
						? 'A plan or checkout is already in progress for this workspace.'
						: 'The payment page could not be opened.',
				hint:
					selection && err.status !== 409
						? 'Review your choices and confirm renewal to try again.'
						: 'Check your billing status and try again.',
				requestId: err.requestId
			}
		});
	}
	const origin =
		operation === 'checkout' ? 'https://checkout.stripe.com' : 'https://billing.stripe.com';
	redirect(303, target, { external: [origin] });
}
