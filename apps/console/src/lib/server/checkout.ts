// Plan labels, the checkout form's fields and the hosted Checkout redirect, shared by Billing
// and the self-serve /start page so both send exactly the same selection to the API.
import { fail, redirect, type Cookies } from '@sveltejs/kit';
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

const retryCookie = '__Host-kofra_checkout_retry';
const retryCookieOptions = {
	path: '/',
	httpOnly: true,
	secure: true,
	sameSite: 'lax',
	maxAge: 30 * 60
} as const;

type CheckoutScope = Pick<App.Locals, 'me' | 'member'>;

function retryScope({ me, member }: CheckoutScope) {
	return me && member ? JSON.stringify([me.session.id, member.id]) : null;
}

function validRegion(region: unknown): region is CheckoutSelection['tax_region'] {
	return region === 'EU' || region === 'UK' || region === 'other';
}

/** Recovery survives a failed page load, scoped to this sign-in and workspace. */
export function checkoutRetry(cookies: Cookies, locals: CheckoutScope) {
	const scope = retryScope(locals);
	if (!scope) return null;
	const saved = new URLSearchParams(cookies.get(retryCookie));
	const plan = saved.get('plan');
	const region = saved.get('region');
	return saved.get('scope') === scope && plan && plan.length <= 40 && validRegion(region)
		? { plan, region }
		: null;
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
		!validRegion(region) ||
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
	locals: Pick<App.Locals, 'apiFetch'> & CheckoutScope,
	operation: 'checkout' | 'portal',
	selection?: CheckoutSelection,
	cookies?: Cookies
) {
	const scope = selection && cookies ? retryScope(locals) : null;
	let target: string;
	try {
		target = await openBilling(locals.apiFetch!, operation, selection);
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		if (selection && cookies && scope) {
			// The billing state may also be down when the failed POST reloads the page.
			const retry = new URLSearchParams({
				scope,
				plan: selection.plan,
				region: selection.tax_region
			});
			cookies.set(retryCookie, retry.toString(), retryCookieOptions);
		}
		return fail(err.status === 409 ? 409 : 503, {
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
	if (scope) cookies?.delete(retryCookie, { path: retryCookieOptions.path });
	const origin =
		operation === 'checkout' ? 'https://checkout.stripe.com' : 'https://billing.stripe.com';
	redirect(303, target, { external: [origin] });
}
