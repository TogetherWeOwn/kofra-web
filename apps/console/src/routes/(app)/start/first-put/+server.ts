import { error, json } from '@sveltejs/kit';
import { BillingError, firstPutStored } from '#lib/server/billing.js';
import { finishStart } from '#lib/server/self-serve.js';
import type { RequestHandler } from './$types';

/**
 * Whether the workspace's first file has arrived. /start asks every few seconds after showing
 * the upload commands. Reading it changes nothing but the API's one-time first_put count.
 */
export const GET: RequestHandler = async ({ locals, cookies }) => {
	if (locals.mode !== 'live' || !locals.selfServe?.on || locals.member?.state !== 'active')
		error(404, { message: 'Not found.' });
	try {
		const stored = await firstPutStored(locals.apiFetch!);
		// The path is finished: later sign-ins go to the overview again.
		if (stored) finishStart(cookies);
		return json({ stored }, { headers: { 'cache-control': 'no-store' } });
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		return json(
			{ stored: false, retry: err.status === 429 || err.status >= 500 },
			{ status: err.status === 404 ? 404 : 503, headers: { 'cache-control': 'no-store' } }
		);
	}
};
