import { error, json } from '@sveltejs/kit';
import { BillingError, firstPutStored } from '#lib/server/billing.js';
import type { RequestHandler } from './$types';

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
