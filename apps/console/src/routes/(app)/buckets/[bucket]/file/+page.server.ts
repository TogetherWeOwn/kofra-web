import { resolve } from '$app/paths';
import { error } from '@sveltejs/kit';
import { fileFolderHref } from '#lib/links.js';
import { loadFailed } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const { files } = locals;
	if (!files.details) error(404, { message: 'Not found.' });
	const key = url.searchParams.get('key') ?? '';
	const cursor = url.searchParams.get('cursor');
	try {
		const [file, access] = await Promise.all([
			files.details(params.bucket, key),
			files.access(params.bucket)
		]);
		const canWrite = access === 'read_write';
		const back = fileFolderHref(params.bucket, key, cursor);
		return {
			bucket: params.bucket,
			file,
			cursor,
			back,
			canWrite,
			buckets: canWrite
				? (await locals.api.buckets.list({ limit: 100 })).data.map((b) => b.name)
				: [],
			crumbs: [
				{ label: 'Buckets', href: resolve('/(app)/buckets') },
				{ label: params.bucket, href: back },
				{ label: key.slice(key.lastIndexOf('/') + 1) }
			]
		};
	} catch (err) {
		loadFailed(err);
	}
};
