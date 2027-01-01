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
	bucketRecovery,
	bucketSubmission,
	chosenPlan,
	planId,
	firstUploadKey,
	markStart,
	setPlan,
	firstBucketName,
	taxRegion
} from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

function open(locals: App.Locals) {
	if (locals.mode !== 'live' || !locals.selfServe?.on) error(404, { message: 'Not found.' });
}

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
	if (locals.member?.state !== 'active')
		return { stage: 'setting_up' as const, crumbs, ...startWait(url, 'setting_up') };
	if (!locals.workspace.features.billing) redirect(303, '/');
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
			: live.card_missing
				? ('billing' as const)
				: returned
					? ('checkout_return' as const)
					: live.checkout && live.options.length
						? ('choose' as const)
						: live.plan
							? ('billing' as const)
							: ('waiting' as const);
	const [firstStored, startedKey] =
		stage === 'paid'
			? await Promise.all([
					firstPutStored(locals.apiFetch!).catch(() => null),
					newestFirstKey(locals).catch(() => null)
				])
			: [null, null];
	const started = startedKey?.bucket ?? null;
	const typed = url.searchParams.get('bucket');
	const kept = typed && BUCKET_NAME.test(typed) ? typed : null;
	const recovery =
		stage === 'paid' && !firstStored ? await bucketRecovery(cookies, locals.member.id) : null;
	if (request.method === 'GET') recovery?.prune();
	const recovered =
		recovery?.bucket &&
		(!startedKey ||
			(Number.isFinite(startedKey.at) && recovery.time !== null && recovery.time > startedKey.at))
			? recovery.bucket
			: null;
	const bucket = kept ?? recovered ?? started ?? (await firstBucketName(locals.member.id));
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
		resumed: started !== null && bucket === started,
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
		markStart(cookies);
		const plan = planId(selection.plan);
		if (plan) setPlan(cookies, plan);
		return liveAction(locals, 'checkout', selection, cookies);
	},
	provision: async ({ locals, request, cookies }) => {
		open(locals);
		const submitted = locals.bucketSubmission ?? bucketSubmission();
		const form = await request.formData();
		// Bucket names are lowercase only, and phone keyboards capitalize the first letter.
		const bucket = String(form.get('bucket') ?? '')
			.trim()
			.toLowerCase();
		if (!BUCKET_NAME.test(bucket)) return fail(400, { bucket, invalid: 'bucket' as const });
		requireFreshStep(locals, confirmThenBack(bucket));
		billingFor(locals);
		const recovery = await bucketRecovery(cookies, locals.member!.id);
		const billing = await getBilling(locals.apiFetch!).catch(() => null);
		if (billing?.capacity_status !== 'paid') {
			const blocked = { bucket, provisionBlocked: true };
			recovery.save(submitted, bucket);
			if (billing?.card_missing)
				return fail(409, { ...blocked, problem: { message: planHold(billing).message } });
			return fail(billing ? 409 : 503, {
				...blocked,
				problem: {
					message: billing
						? 'Your payment is not confirmed yet.'
						: 'Billing is temporarily unavailable.',
					hint: 'Reload this page in a moment.'
				}
			});
		}
		const failed = (err: unknown) => {
			recovery.save(submitted, bucket);
			return actionFailed(err, { bucket });
		};
		try {
			await locals.api.buckets.create({ body: { name: bucket } });
		} catch (err) {
			if (!(err instanceof KofraError && err.code === 'bucket_already_exists')) return failed(err);
			try {
				await locals.api.buckets.get({ bucket });
			} catch {
				return failed(err);
			}
		}
		let result;
		try {
			result = await firstKey(locals, bucket, firstUploadKey(locals.member!.id, bucket));
		} catch (err) {
			return failed(err);
		}
		recovery.complete(submitted);
		if (!result.replay) return result;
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
