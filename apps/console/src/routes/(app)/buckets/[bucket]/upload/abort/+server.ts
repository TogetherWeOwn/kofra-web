import { answer, readJson, storedFiles } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const files = storedFiles(locals);
	const body = await readJson(request);
	return answer(async () => {
		const g = await files.uploadGrant(
			params.bucket,
			typeof body.token === 'string' ? body.token : null,
			['multipart', 'copy'],
			{ expired: true }
		);
		await files.abort(g);
		return { aborted: true };
	});
};
