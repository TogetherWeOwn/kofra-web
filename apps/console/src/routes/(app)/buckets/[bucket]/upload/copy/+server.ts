import { answer, liveFiles } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

/** Stores a part of a started copy, or the whole file when it has no parts (no `n`). */
export const POST: RequestHandler = async ({ locals, params, url }) => {
	const files = liveFiles(locals);
	const n = url.searchParams.get('n');
	return answer(async () => {
		const token = url.searchParams.get('t');
		if (n !== null) {
			const g = await files.uploadGrant(params.bucket, token, 'multipart');
			const part = /^[0-9]{1,5}$/.test(n) ? Number(n) : 0;
			return { part, etag: (await files.copyPart(g, part)).etag };
		}
		const g = await files.uploadGrant(params.bucket, token, 'put');
		await files.copyPart(g, null);
		return { key: g.k, size: g.s, moved: await files.finishMove(g) };
	});
};
