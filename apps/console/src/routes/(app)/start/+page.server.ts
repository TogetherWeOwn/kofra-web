import { error, fail, redirect } from '@sveltejs/kit';
import { KofraError, paginate } from '@kofra/api';
import { hasFreshStep, requireFreshStep } from '#lib/server/account/actions.js';
import { actionFailed } from '#lib/server/api.js';
import { BillingError, firstPutStored, getBilling } from '#lib/server/billing.js';
import { planHold } from '#lib/server/plan-hold.js';
import { startWait } from '#lib/server/start-wait.js';
import {
	checkoutRetry,
	checkoutReturnState,
	dollars,
	labelPlan,
	liveAction,
	readCheckout
} from '#lib/server/checkout.js';
import {
	BUCKET_NAME,
	chosenPlan,
	planId,
	firstUploadKey,
	markStart,
	setPlan,
	firstBucketName,
	taxRegion
} from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

// The self-serve path after sign-up: choose the plan and pay (hosted Stripe Checkout), then
// create the first bucket and an access key for it, then upload the first file.

function open(locals: App.Locals) {
	if (locals.mode !== 'live' || !locals.selfServe?.on) error(404, { message: 'Not found.' });
}

// The identity check for a stale sign-in step returns here with the bucket name kept.
const confirmThenBack = (bucket: string) => `/start?bucket=${encodeURIComponent(bucket)}`;

function billingFor(locals: App.Locals) {
	if (!locals.workspace.features.billing)
		error(404, { message: 'There is no billing for this workspace.' });
}

export const load: PageServerLoad = async ({
	locals,
	url,
	cookies,
	request,
	platform,
	depends
}) => {
	open(locals);
	const crumbs = [{ label: 'Get started' }];
	// A new workspace gets its storage within seconds; the page waits for it here.
	if (locals.member?.state !== 'active')
		return { stage: 'setting_up' as const, crumbs, ...startWait(url, 'setting_up') };
	if (!locals.workspace.features.billing) redirect(303, '/');
	// ?plan only preselects for this page; the sign-up and checkout posts keep the choice.
	const asked = planId(url.searchParams.get('plan'));
	const checkout = url.searchParams.get('checkout');
	const returned = checkout === 'done';
	if (returned) depends('console:billing');
	const retry = checkoutRetry(cookies, locals);
	let live;
	try {
		live = await getBilling(locals.apiFetch!, returned ? AbortSignal.timeout(5000) : undefined);
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		if (returned && err.status !== 404)
			return { stage: 'checkout_return' as const, checkoutReturn: 'unavailable' as const, crumbs };
		error(err.status === 404 ? 404 : 503, {
			message: 'Billing is temporarily unavailable.',
			requestId: err.requestId,
			checkoutRecovery: err.status !== 404 && retry ? 'start' : undefined
		});
	}
	const country =
		platform?.cf?.country ?? (request as Request & { cf?: { country?: string } }).cf?.country;
	const stage =
		live.capacity_status === 'paid'
			? ('paid' as const)
			: returned
				? ('checkout_return' as const)
				: live.checkout && live.options.length
					? ('choose' as const)
					: live.plan
						? ('billing' as const)
						: ('waiting' as const);
	// Once paid, each load checks for the first file (this is also "Check again" without
	// JavaScript), so a finished path shows its result instead of offering another key.
	const [firstStored, started] =
		stage === 'paid'
			? await Promise.all([
					firstPutStored(locals.apiFetch!).catch(() => null),
					newestFirstKey(locals).then(
						(k) => k?.bucket ?? null,
						() => null
					)
				])
			: [null, null];
	// A name carried back from the identity check is what the person just typed, so it wins over
	// the bucket of an earlier start. Neither: the suggested name.
	const typed = url.searchParams.get('bucket');
	const kept = typed && BUCKET_NAME.test(typed) ? typed : null;
	const bucket = kept ?? started ?? (await firstBucketName(locals.member.id));
	return {
		stage,
		...startWait(url, stage),
		hold: stage === 'billing' ? planHold(live) : null,
		firstStored,
		crumbs,
		checkout,
		checkoutReturn: returned ? checkoutReturnState(live) : null,
		live: { ...live, options: live.options.map(labelPlan) },
		extraDownloadPrice: dollars.format(live.pricing.extra_per_gb),
		preferredPlan: asked ?? retry?.plan ?? chosenPlan(cookies) ?? live.preferred_plan,
		region: retry?.region ?? taxRegion(country),
		bucket,
		// The page says so only when the bucket shown is the one an earlier start made.
		resumed: started !== null && bucket === started,
		// Server-side text keeps it out of the client bundle. When creating the key will ask for
		// the password again, the help says so before the click.
		bucketHelp: `Lowercase letters, digits and hyphens. The key can read and write this bucket only.${
			stage === 'paid' && !hasFreshStep(locals)
				? ' Kofra asks you to confirm it’s you before it creates the key, then brings you back here.'
				: ''
		}`,
		webdav: locals.selfServe!.webdavEndpoint
	} as const;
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
		return liveAction(locals, 'checkout', selection, cookies);
	},
	provision: async ({ locals, request }) => {
		open(locals);
		const form = await request.formData();
		// Bucket names are lowercase only, and phone keyboards capitalize the first letter.
		const bucket = String(form.get('bucket') ?? '')
			.trim()
			.toLowerCase();
		if (!BUCKET_NAME.test(bucket)) return fail(400, { bucket, invalid: 'bucket' as const });
		// A key that can write is a credential change: it needs a fresh sign-in step.
		requireFreshStep(locals, confirmThenBack(bucket));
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
		let result;
		try {
			result = await firstKey(locals, bucket, firstUploadKey(locals.member!.id, bucket));
		} catch (err) {
			return actionFailed(err, { bucket });
		}
		if (!result.replay) return result;
		// A replay names the bucket's original key, which a later "Replace" may have revoked.
		// Offer the live first-upload key for this bucket instead, so "Replace" still works.
		const live = await newestFirstKey(locals, bucket).catch(() => null);
		return live ? { replay: { id: live.id, bucket } } : result;
	},
	replace: async ({ locals, request }) => {
		open(locals);
		billingFor(locals);
		const form = await request.formData();
		const bucket = String(form.get('bucket') ?? '');
		const keyId = String(form.get('key_id') ?? '');
		if (!BUCKET_NAME.test(bucket) || !/^[A-Za-z0-9_-]{1,64}$/.test(keyId))
			return fail(400, { problem: { message: 'That key cannot be replaced here.' } });
		requireFreshStep(locals, confirmThenBack(bucket));
		// Only this workspace's first-upload key for this bucket: listed for this workspace,
		// with every grant on that one bucket.
		let key;
		try {
			const list = (a: { limit?: number; cursor?: string }) => locals.api.keys.list(a);
			for await (const k of paginate(list, { limit: 200 }))
				if (k.id === keyId) {
					key = k;
					break;
				}
		} catch (err) {
			return actionFailed(err, { bucket });
		}
		if (!key || !key.grants.length || key.grants.some((g) => g.bucket !== bucket))
			return fail(404, {
				bucket,
				problem: { message: 'That key is not this workspace’s key for this bucket.' }
			});
		// A replacement is made only once the revoke is confirmed: a success, or a definite
		// "no such key". Any other answer (a revoke in progress, a rate limit, a server or
		// network error) stops here and creates nothing.
		try {
			await locals.api.keys.revoke({ key_id: keyId });
		} catch (err) {
			const gone =
				err instanceof KofraError && (err.code === 'key_not_found' || err.status === 404);
			if (!gone)
				return fail(409, {
					bucket,
					replay: { id: keyId, bucket },
					problem: { message: 'The earlier key is still being revoked. Try again in a minute.' }
				});
		}
		try {
			const result = await firstKey(
				locals,
				bucket,
				`${firstUploadKey(locals.member!.id, bucket)}:replace:${keyId}`
			);
			if (!result.created) return { replay: result.replay };
			return { created: { ...result.created, replaced: true } };
		} catch (err) {
			return actionFailed(err, { bucket });
		}
	}
};

const FIRST_KEY = 'First upload';

/**
 * The newest live first-upload key (one read-write grant), on `bucket` if given. /start offers
 * its bucket again to someone who left before the first file arrived, so continuing reuses that
 * bucket and key rather than creating a second pair. One page of keys is enough: a new
 * workspace has a handful.
 */
async function newestFirstKey(locals: App.Locals, bucket?: string) {
	const { data } = await locals.api.keys.list({ limit: 200 });
	let newest: { id: string; bucket: string; at: number } | null = null;
	for (const key of data) {
		const [grant, ...more] = key.grants;
		if (key.name !== FIRST_KEY || !grant || more.length || grant.access !== 'read_write') continue;
		if (!BUCKET_NAME.test(grant.bucket) || (bucket && grant.bucket !== bucket)) continue;
		const at = Date.parse(key.created_at);
		if (!newest || at > newest.at) newest = { id: key.id, bucket: grant.bucket, at };
	}
	return newest;
}

/**
 * Creates the bucket's first-upload key under `idempotencyKey`, so a retried request replays
 * its earlier answer instead of making another key. The secret exists outside the API only in
 * the first answer, which is shown once and neither stored nor logged (pages are private,
 * no-store). A replay has no secret: the page then shows the key's ID and lets the person
 * keep it (if they saved the secret) or replace it.
 */
async function firstKey(locals: App.Locals, bucket: string, idempotencyKey: string) {
	const key = await locals.api.keys.create(
		{ body: { name: FIRST_KEY, grants: [{ bucket, access: 'read_write' }] } },
		{ idempotencyKey }
	);
	if (!key.secret_access_key) return { replay: { id: key.id, bucket }, created: undefined };
	return {
		replay: undefined,
		created: {
			id: key.id,
			name: key.name,
			grants: key.grants,
			secret: key.secret_access_key,
			endpoint: key.s3_endpoint,
			bucket,
			replaced: false
		}
	};
}
