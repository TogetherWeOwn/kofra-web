import { answer, liveFiles } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

/** Stores a part of a started copy, or the whole file when it has no parts (no `n`). */
export const POST: RequestHandler = async ({ locals, params, url }) => {
	const files = liveFiles(locals);
	const n = url.searchParams.get('n');
	return answer(async () => {
		const g = await files.uploadGrant(params.bucket, url.searchParams.get('t'), 'copy');
		if (n !== null) {
			const part = /^[0-9]{1,5}$/.test(n) ? Number(n) : 0;
			return { part, etag: (await files.copyPart(g, part)).etag };
		}
		await files.copyWhole(g);
		return { key: g.k, size: g.s };
	});
};
