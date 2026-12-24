import { resolve } from '$app/paths';
import { bucketHref } from '#lib/links.js';
import { fail, redirect } from '@sveltejs/kit';
import { KofraError, type Plan } from '@kofra/api';
import { actionFailed, describe, loadFailed } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

// Only the demo deletes a bucket that once held files.
const DEMO_HINT = 'Delete every file in the bucket first, then delete the bucket.';

/** Whether the console shows nothing in the bucket; null when it could not tell. */
const looksEmpty = (files: App.Locals['files'], bucket: string) =>
	files.list(bucket, '').then(
		(l) => (l.folders.length + l.files.length > 0 ? false : l.next === null ? true : null),
		() => null
	);

export const load: PageServerLoad = async ({ locals, params }) => {
	let bucket;
	try {
		bucket = await locals.api.buckets.get({ bucket: params.bucket });
	} catch (err) {
		loadFailed(err);
	}
	const crumbs = [
		{ label: 'Buckets', href: resolve('/(app)/buckets') },
		{ label: bucket.name, href: bucketHref(bucket.name) },
		{ label: 'Delete' }
	];
	try {
		const plan = (await locals.api.buckets.delete({ bucket: bucket.name, dry_run: true })) as Plan;
		return {
			bucket,
			plan,
			// The dry run passes for an emptied bucket too, whatever its summary says.
			mayBeKept: !locals.workspace.features.sample,
			blocked: null,
			blockedTitle: null,
			uploads: 0,
			recentUploads: 0,
			unreachableUploads: 0,
			uncountedUploads: false,
			uploadsToken: null,
			crumbs
		};
	} catch (err) {
		if (err instanceof KofraError && err.code === 'bucket_not_empty') {
			const shown = describe(err);
			if (locals.workspace.features.sample)
				return {
					bucket,
					plan: null,
					mayBeKept: false,
					blocked: { ...shown, hint: DEMO_HINT },
					blockedTitle: 'This bucket still holds files',
					uploads: 0,
					recentUploads: 0,
					unreachableUploads: 0,
					uncountedUploads: false,
					uploadsToken: null,
					crumbs
				};
			// Unfinished uploads also keep a bucket.
			const open = locals.files.openUploads
				? await locals.files.openUploads(bucket.name).catch(() => null)
				: null;
			const onlyUploads =
				open !== null && open.empty && open.stale + open.unreachable + open.recent > 0;
			const canStop =
				onlyUploads &&
				open.stale > 0 &&
				(await locals.files.access(bucket.name).catch(() => null)) === 'read_write';
			const empty = locals.files.openUploads
				? (open?.empty ?? null)
				: await looksEmpty(locals.files, bucket.name);
			return {
				bucket,
				plan: null,
				mayBeKept: false,
				blocked:
					empty && !onlyUploads
						? {
								...shown,
								hint: `The console lists no files in it, but it cannot show every file name, and the count may be out of date. ${shown.hint}`
							}
						: shown,
				blockedTitle: onlyUploads
					? 'This bucket has unfinished uploads'
					: empty === null
						? 'This bucket cannot be deleted'
						: empty
							? 'This bucket looks empty in the console'
							: 'This bucket still holds files',
				uploads: canStop ? open.stale : 0,
				recentUploads: onlyUploads ? open.recent : 0,
				unreachableUploads: onlyUploads ? open.unreachable : 0,
				uncountedUploads: onlyUploads && open.capped,
				uploadsToken: canStop ? open.token : null,
				crumbs
			};
		}
		if (err instanceof KofraError && err.code === 'role_forbidden')
			return {
				bucket,
				plan: null,
				mayBeKept: false,
				blocked: describe(err),
				blockedTitle: locals.workspace.protectedBuckets.includes(bucket.name)
					? 'This bucket is protected'
					: 'Your role does not allow this',
				uploads: 0,
				recentUploads: 0,
				unreachableUploads: 0,
				uncountedUploads: false,
				uploadsToken: null,
				crumbs
			};
		loadFailed(err);
	}
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const form = await request.formData();
		if (String(form.get('confirm') ?? '') !== params.bucket) return fail(400, { mismatch: true });
		try {
			await locals.api.buckets.delete({ bucket: params.bucket });
		} catch (err) {
			// The dry run passes for an emptied bucket too: only the deletion tells that storage keeps it.
			if (err instanceof KofraError && err.code === 'bucket_not_empty') {
				const { message, hint, requestId } = describe(err);
				return fail(409, {
					problem: locals.workspace.features.sample
						? { message, hint: DEMO_HINT, requestId }
						: { message: `The bucket "${params.bucket}" was not deleted.`, hint, requestId }
				});
			}
			return actionFailed(err);
		}
		redirect(303, `/buckets?deleted=${encodeURIComponent(params.bucket)}`);
	}
};
