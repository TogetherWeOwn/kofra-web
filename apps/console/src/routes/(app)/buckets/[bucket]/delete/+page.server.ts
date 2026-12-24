import { resolve } from '$app/paths';
import { bucketHref } from '#lib/links.js';
import { fail, redirect } from '@sveltejs/kit';
import { KofraError, type Plan } from '@kofra/api';
import { actionFailed, describe, loadFailed } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

/** Whether the console shows nothing in the bucket. */
const looksEmpty = (files: App.Locals['files'], bucket: string) =>
	files.list(bucket, '').then(
		(l) => l.folders.length + l.files.length === 0 && l.next === null,
		() => false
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
			const hidden = !locals.files.openUploads && (await looksEmpty(locals.files, bucket.name));
			const shown = hidden
				? {
						...describe(err),
						hint: 'A file with a name the console cannot show is still in it. Remove it with an S3 tool, for example aws s3 rm.'
					}
				: describe(err);
			return {
				bucket,
				plan: null,
				blocked: onlyUploads ? { ...shown, hint: undefined } : shown,
				blockedTitle: onlyUploads
					? 'This bucket has unfinished uploads'
					: hidden
						? 'This bucket looks empty but is not'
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
			// Empty at the dry run but refused now: storage keeps every bucket that held a file or an
			// upload once.
			if (err instanceof KofraError && err.code === 'bucket_not_empty') {
				const { message, requestId } = describe(err);
				const kept = !locals.files.openUploads && (await looksEmpty(locals.files, params.bucket));
				return fail(409, {
					problem: {
						message: kept
							? `The bucket "${params.bucket}" has held files or uploads before. Storage keeps such a bucket, even when it is empty.`
							: message,
						requestId
					}
				});
			}
			return actionFailed(err);
		}
		redirect(303, `/buckets?deleted=${encodeURIComponent(params.bucket)}`);
	}
};
