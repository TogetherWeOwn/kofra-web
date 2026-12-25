import { json } from '@sveltejs/kit';
import { bucketList } from '#lib/server/bucket-list.js';
import type { RequestHandler } from './$types';

/** The file list for the page to refresh itself; `prefix` and `cursor` as in the page's address. */
export const GET: RequestHandler = async ({ locals, params, url }) =>
	json(await bucketList(locals, params.bucket, url));
