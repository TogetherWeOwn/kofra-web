import { error, json } from '@sveltejs/kit';
import { BillingError, firstPutStored } from '#lib/server/billing.js';
import type { RequestHandler } from './$types';

/**
 * Whether the workspace's first file has arrived. /start asks every few seconds after showing
 * the upload commands. It changes nothing here (the self-serve cookies expire on their own);
 * the API counts the funnel's first_put step once. Signed-out and self-serve-off answers come
 * from the live hook (401 JSON and 404).
 */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.mode !== 'live' || !locals.selfServe?.on || locals.member?.state !== 'active')
		error(404, { message: 'Not found.' });
	try {
		const stored = await firstPutStored(locals.apiFetch!);
		return json({ stored }, { headers: { 'cache-control': 'no-store' } });
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		return json(
			{ stored: false, retry: err.status === 429 || err.status >= 500 },
			{ status: err.status === 404 ? 404 : 503, headers: { 'cache-control': 'no-store' } }
		);
	}
};
