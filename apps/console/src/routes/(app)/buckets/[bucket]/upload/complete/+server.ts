import { LiveFiles } from '#lib/server/live-files.js';
import { answer, readJson, storedFiles } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const files = storedFiles(locals);
	const body = await readJson(request);
	return answer(async () => {
		const g = await files.uploadGrant(
			params.bucket,
			typeof body.token === 'string' ? body.token : null,
			['multipart', 'copy']
		);
		const parts = Array.isArray(body.parts)
			? body.parts.map((p) => ({
					part: Number((p as { part?: unknown })?.part),
					etag: String((p as { etag?: unknown })?.etag ?? '')
				}))
			: [];
		await files.complete(g, parts);
		const move = files instanceof LiveFiles ? await files.finishMove(g) : null;
		// `again`: an earlier try got no answer. A move has just asked storage about its copy.
		if (move === null && body.again === true) await files.confirmStored(g);
		return { key: g.k, size: g.s, move };
	});
};
