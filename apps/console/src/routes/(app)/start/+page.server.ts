import { error, fail } from '@sveltejs/kit';
import { KofraError } from '@kofra/api';
import { requireFreshStep } from '#lib/server/account/actions.js';
import { actionFailed } from '#lib/server/api.js';
import { BillingError, firstPutStored, getBilling } from '#lib/server/billing.js';
import { dollars, labelPlan, liveAction, readCheckout } from '#lib/server/checkout.js';
import {
	BUCKET_NAME,
	chosenPlan,
	planId,
	firstBucket,
	firstUploadKey,
	keepFirstBucket,
	markStart,
	setPlan,
	suggestBucket,
	taxRegion
} from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

// The self-serve path after sign-up: choose the plan and pay (hosted Stripe Checkout), then
// create the first bucket and an access key for it, then upload the first file.

function open(locals: App.Locals) {
	if (locals.mode !== 'live' || !locals.selfServe?.on) error(404, { message: 'Not found.' });
}

function billingFor(locals: App.Locals) {
	if (!locals.workspace.features.billing)
		error(404, { message: 'There is no billing for this workspace.' });
}

export const load: PageServerLoad = async ({ locals, url, cookies, request, platform }) => {
	open(locals);
	const crumbs = [{ label: 'Get started' }];
	// A new workspace gets its storage within seconds; the page waits for it here.
	if (locals.member?.state !== 'active') return { stage: 'setting_up' as const, crumbs };
	billingFor(locals);
	// ?plan only preselects for this page; the sign-up and checkout posts keep the choice.
	const asked = planId(url.searchParams.get('plan'));
	let live;
	try {
		live = await getBilling(locals.apiFetch!);
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		error(err.status === 404 ? 404 : 503, {
			message: 'Billing is temporarily unavailable.',
			requestId: err.requestId
		});
	}
	const checkout = url.searchParams.get('checkout');
	const country =
		platform?.cf?.country ?? (request as Request & { cf?: { country?: string } }).cf?.country;
	const stage =
		live.capacity_status === 'paid'
			? ('paid' as const)
			: checkout === 'done'
				? ('confirming' as const)
				: live.checkout && live.options.length
					? ('choose' as const)
					: live.plan
						? ('billing' as const)
						: ('waiting' as const);
	// Once paid, each load checks for the first file (this is also "Check again" without
	// JavaScript), so a finished path shows its result instead of offering another key.
	const firstStored =
		stage === 'paid' ? await firstPutStored(locals.apiFetch!).catch(() => null) : null;
	return {
		stage,
		firstStored,
		crumbs,
		checkout,
		live: { ...live, options: live.options.map(labelPlan) },
		extraDownloadPrice: dollars.format(live.pricing.extra_per_gb),
		preferredPlan: asked ?? chosenPlan(cookies) ?? live.preferred_plan,
		region: taxRegion(country),
		bucket: firstBucket(cookies) ?? suggestBucket(),
		webdav: locals.selfServe!.webdavEndpoint
	};
};

export const actions: Actions = {
	checkout: async ({ locals, request, cookies }) => {
		open(locals);
		billingFor(locals);
		const selection = readCheckout(await request.formData());
		if (!selection)
			return fail(400, {
				problem: { message: 'Choose a plan and confirm renewal before continuing.' }
			});
		// Stripe returns to /billing; these bring the person back to /start.
		markStart(cookies);
		const plan = planId(selection.plan);
		if (plan) setPlan(cookies, plan);
		return liveAction(locals, 'checkout', selection);
	},
	provision: async ({ locals, request, cookies }) => {
		open(locals);
		const form = await request.formData();
		const bucket = String(form.get('bucket') ?? '').trim();
		if (!BUCKET_NAME.test(bucket)) return fail(400, { bucket, invalid: 'bucket' as const });
		// A key that can write is a credential change: it needs a fresh sign-in step.
		requireFreshStep(locals, '/start');
		billingFor(locals);
		// Nothing is created before the payment is confirmed (the API refuses write keys anyway).
		const paid = await getBilling(locals.apiFetch!).then(
			(b) => b.capacity_status === 'paid',
			() => null
		);
		if (paid !== true)
			return fail(paid === false ? 409 : 503, {
				bucket,
				problem: {
					message:
						paid === false
							? 'Your payment is not confirmed yet.'
							: 'Billing is temporarily unavailable.',
					hint: 'Reload this page in a moment.'
				}
			});
		// Kept before anything is created, so a lost answer is retried with the same name.
		keepFirstBucket(cookies, bucket);
		try {
			await locals.api.buckets.create({ body: { name: bucket } });
		} catch (err) {
			// The same name again (a second click, a reload): reuse the bucket if it is ours.
			if (!(err instanceof KofraError && err.code === 'bucket_already_exists'))
				return actionFailed(err, { bucket });
			try {
				await locals.api.buckets.get({ bucket });
			} catch {
				return actionFailed(err, { bucket });
			}
		}
		try {
			const created = await firstUploadKeyFor(locals, bucket);
			if (!created)
				return fail(409, {
					bucket,
					problem: {
						message: 'The key could not be created.',
						hint: 'Create one on the Access keys page.'
					}
				});
			return { created: { ...created, bucket } };
		} catch (err) {
			return actionFailed(err, { bucket });
		}
	}
};

const MAX_KEY_ATTEMPTS = 5;

/**
 * Creates the bucket's first-upload key and returns it with its secret. Each attempt has its
 * own stable idempotency key, so a retried request replays its earlier answer. A replay has no
 * secret: nobody saw that key's secret, so it is revoked before the next attempt, and no
 * active key whose secret was never shown is left behind.
 */
async function firstUploadKeyFor(locals: App.Locals, bucket: string) {
	const body = { name: 'First upload', grants: [{ bucket, access: 'read_write' as const }] };
	let replaced = false;
	for (let attempt = 1; attempt <= MAX_KEY_ATTEMPTS; attempt++) {
		const key = await locals.api.keys.create(
			{ body },
			{ idempotencyKey: firstUploadKey(locals.member!.id, bucket, attempt) }
		);
		// The only time the secret exists outside the API: this one response, shown once and
		// neither stored nor logged (pages are private, no-store).
		if (key.secret_access_key)
			return {
				id: key.id,
				name: key.name,
				grants: key.grants,
				secret: key.secret_access_key,
				endpoint: key.s3_endpoint,
				replaced
			};
		try {
			await locals.api.keys.revoke({ key_id: key.id });
		} catch (err) {
			// Already revoked by an earlier attempt: go on to the next one.
			if (!(err instanceof KofraError && (err.status === 404 || err.status === 409))) throw err;
		}
		replaced = true;
	}
	return null;
}
