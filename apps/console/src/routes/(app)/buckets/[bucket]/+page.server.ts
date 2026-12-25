import { resolve } from '$app/paths';
import { bucketHref } from '#lib/links.js';
import { bucketList } from '#lib/server/bucket-list.js';
import { folderCrumbs } from '#lib/paths.js';
import type { PageServerLoad } from './$types';

const count = (v: string | null) => (v && /^[0-9]{1,4}$/.test(v) ? Number(v) : 0);

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const list = await bucketList(locals, params.bucket, url);
	const { bucket, prefix, access } = list;
	const features = locals.workspace.features;
	return {
		...list,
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
