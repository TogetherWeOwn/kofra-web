import { error } from '@sveltejs/kit';
import { validPrefix } from '#lib/paths.js';
import { loadFailed } from './api.js';
import { FileError } from './files.js';

/** What the page of a bucket shows of its files, read anew. */
export async function bucketList(locals: App.Locals, name: string, url: URL) {
	const prefix = url.searchParams.get('prefix') ?? '';
	const cursor = url.searchParams.get('cursor') ?? undefined;
	if (!validPrefix(prefix)) error(400, { message: 'That folder path is not valid.' });
	let bucket;
	try {
		bucket = await locals.api.buckets.get({ bucket: name });
	} catch (err) {
		loadFailed(err);
	}
	try {
		const [listing, access, countsComplete, countsCapped] = await Promise.all([
			locals.files.list(bucket.name, prefix, cursor),
			locals.files.access(bucket.name),
			locals.countsComplete(),
			locals.countsCapped?.(bucket.name) ?? false
		]);
		const features = locals.workspace.features;
		return {
			canWrite: access === 'read_write',
			canDeleteBucket:
				features.deleteBuckets &&
				(access === 'read_write' || features.sample) &&
				!locals.workspace.protectedBuckets.includes(bucket.name),
			canDelete: features.deleteFiles && access === 'read_write',
			bucket,
			prefix,
			cursor: cursor ?? null,
			listing,
			access,
			countsComplete,
			countsCapped
		};
	} catch (err) {
		if (err instanceof FileError) error(err.status, { message: err.message, hint: err.hint });
		throw err;
	}
}

export type BucketList = Awaited<ReturnType<typeof bucketList>>;
