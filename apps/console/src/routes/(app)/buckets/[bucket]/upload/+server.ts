import { error } from '@sveltejs/kit';
import { validKey } from '#lib/paths.js';
import { answer } from '#lib/server/uploads.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request, url }) => {
	if (!(request.headers.get('content-type') ?? '').startsWith('application/json'))
		error(415, { message: 'Send JSON.' });
	const body = (await request.json().catch(() => null)) as {
		key?: unknown;
		size?: unknown;
		type?: unknown;
	} | null;
	const key = body?.key;
	const size = body?.size;
	const type = typeof body?.type === 'string' ? body.type : '';
	if (typeof key !== 'string' || !validKey(key))
		error(400, { message: 'That file name or path is not allowed.' });
	if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0)
		error(400, { message: 'The size is missing.' });
	return answer(() => locals.files.startUpload(params.bucket, key, size, type, url.origin));
};
