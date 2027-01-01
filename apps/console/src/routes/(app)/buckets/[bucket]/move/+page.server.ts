import { resolve } from '$app/paths';
import { error } from '@sveltejs/kit';
import { fileFolderHref, fileHref } from '#lib/links.js';
import { loadFailed } from '#lib/server/api.js';
import { FileError } from '#lib/server/files.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url }) => {
	const { files } = locals;
	if (!files.confirmMove) error(404, { message: 'Not found.' });
	const q = (name: string) => url.searchParams.get(name) ?? '';
	const move = { key: q('key'), toBucket: q('to_bucket'), toKey: q('to_key') };
	const cursor = url.searchParams.get('cursor');
	try {
		return {
			bucket: params.bucket,
			...move,
			...(await files.confirmMove(params.bucket, move)),
			back: fileHref(params.bucket, move.key, cursor),
			folder: fileFolderHref(params.bucket, move.key, cursor),
			crumbs: [
				{ label: 'Buckets', href: resolve('/(app)/buckets') },
				{ label: params.bucket, href: fileFolderHref(params.bucket, move.key, cursor) },
				{ label: 'Move file' }
			]
		};
	} catch (err) {
		// Going back to a move that already made its copy ends here. Either file can be the only copy.
		if (err instanceof FileError && err.status === 409)
			error(409, {
				message: err.message,
				hint: err.hint,
				links: [
					{ label: 'Open the file at the new place', href: fileHref(move.toBucket, move.toKey) },
					{
						label: 'Open the file at the old place, to move it under another name',
						href: fileHref(params.bucket, move.key, cursor)
					}
				]
			});
		loadFailed(err);
	}
};
