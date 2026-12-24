import { error } from '@sveltejs/kit';
import { validKey } from '#lib/paths.js';
import { answer, liveFiles, readJson } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

/** Starts a copy or move of one file. The answer has the shape of a started upload. */
export const POST: RequestHandler = async ({ locals, params, request, url }) => {
	const files = liveFiles(locals);
	const { key, etag, to_bucket, to_key, move, confirm, token } = await readJson(request);
	if (typeof key !== 'string' || typeof etag !== 'string' || typeof to_bucket !== 'string')
		error(400, { message: 'The file to copy is missing.' });
	if (typeof to_key !== 'string' || !validKey(to_key))
		error(400, { message: 'That file name or path is not allowed.' });
	if (move === true && confirm !== 'yes') error(400, { message: 'Confirm the move first.' });
	return answer(() =>
		files.startCopy(
			params.bucket,
			{
				key,
				etag,
				toBucket: to_bucket,
				toKey: to_key,
				moveToken: move === true ? String(token ?? '') : null
			},
			url.origin
		)
	);
};
