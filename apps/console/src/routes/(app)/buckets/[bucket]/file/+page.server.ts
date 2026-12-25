import { resolve } from '$app/paths';
import { paginate } from '@kofra/api';
import { error } from '@sveltejs/kit';
import { fileFolderHref } from '#lib/links.js';
import { loadFailed } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

async function bucketNames({ api }: App.Locals) {
	const names: string[] = [];
	const list = (a: { limit?: number; cursor?: string }) => api.buckets.list(a);
	for await (const b of paginate(list, { limit: 200 })) names.push(b.name);
	return names;
}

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
			buckets: canWrite ? await bucketNames(locals) : [],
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
