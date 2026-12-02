import { error } from '@sveltejs/kit';
import { BillingError, getBilling } from '#lib/server/billing.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.mode !== 'live' || !locals.workspace.features.billing || !locals.apiFetch)
		error(404, { message: 'Billing terms are unavailable.' });
	try {
		const { terms } = await getBilling(locals.apiFetch);
		return { terms, crumbs: [{ label: 'Billing', href: '/billing' }, { label: 'Terms' }] };
	} catch (err) {
		if (!(err instanceof BillingError)) throw err;
		error(err.status === 404 ? 404 : 503, {
			message: 'Billing terms are unavailable.',
			requestId: err.requestId
		});
	}
};
