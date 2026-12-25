import { resolve } from '$app/paths';
import { bucketHref } from '#lib/links.js';
import { error } from '@sveltejs/kit';
import { loadFailed } from '#lib/server/api.js';
import { FileError } from '#lib/server/files.js';
import type { ConsoleAccess, FileListing } from '#lib/server/files.js';
import { folderCrumbs, validPrefix } from '#lib/paths.js';
import type { PageServerLoad } from './$types';

const count = (v: string | null) => (v && /^[0-9]{1,4}$/.test(v) ? Number(v) : 0);

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const prefix = url.searchParams.get('prefix') ?? '';
	const cursor = url.searchParams.get('cursor') ?? undefined;
	if (!validPrefix(prefix)) error(400, { message: 'That folder path is not valid.' });
	let bucket;
	try {
		bucket = await locals.api.buckets.get({ bucket: params.bucket });
	} catch (err) {
		loadFailed(err);
	}
	const features = locals.workspace.features;
	let listing: FileListing,
		access: ConsoleAccess | null,
		countsComplete: boolean,
		countsCapped: boolean;
	try {
		[listing, access, countsComplete, countsCapped] = await Promise.all([
			locals.files.list(bucket.name, prefix, cursor),
			locals.files.access(bucket.name),
			locals.countsComplete(),
			locals.countsCapped?.(bucket.name) ?? false
		]);
	} catch (err) {
		if (err instanceof FileError) error(err.status, { message: err.message, hint: err.hint });
		throw err;
	}
	return {
		bucket,
		prefix,
		listing,
		cursor: cursor ?? null,
		access,
		canWrite: access === 'read_write',
		canDeleteBucket:
			features.deleteBuckets &&
			(access === 'read_write' || features.sample) &&
			!locals.workspace.protectedBuckets.includes(bucket.name),
		canDelete: features.deleteFiles && access === 'read_write',
		maxDelete: locals.files.maxDelete,
		sample: features.sample,
		canOpen: locals.files.details !== undefined,
		connect: features.connect,
		countsComplete,
		countsCapped,
		folders: folderCrumbs(prefix),
		created: url.searchParams.get('created') === '1',
		removed: {
			deleted: count(url.searchParams.get('deleted')),
			skipped: count(url.searchParams.get('skipped')),
			unconfirmed: count(url.searchParams.get('unconfirmed'))
		},
		crumbs: [
			{ label: 'Buckets', href: resolve('/(app)/buckets') },
			{ label: bucket.name, href: prefix ? bucketHref(bucket.name) : undefined },
			...folderCrumbs(prefix).map((f, i, all) => ({
				label: f.name,
				href: i < all.length - 1 ? bucketHref(bucket.name, f.prefix) : undefined
			}))
		]
	};
};
