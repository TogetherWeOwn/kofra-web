import { loadFailed } from '#lib/server/api.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent, url }) => {
	try {
		const [keys, layout] = await Promise.all([locals.api.keys.list({ limit: 200 }), parent()]);
		const account = layout.account ?? (await locals.api.account.get());
		const more = Boolean(keys.next_cursor);
		const id = url.searchParams.get('revoked');
		// A key missing from an incomplete list may still work, so that takes proof of the revoke.
		const revoked =
			id !== null &&
			/^[A-Z0-9]{16,128}$/.test(id) &&
			!keys.data.some((k) => k.id === id) &&
			(!more || (await locals.revokeProof?.holds(id, url.searchParams.get('proof'))) === true);
		return {
			keys: keys.data,
			more,
			limit: account.limits.active_keys,
			endpoint: account.s3_endpoint,
			revoked: revoked ? id : null,
			crumbs: [{ label: 'Access keys' }]
		};
	} catch (err) {
		loadFailed(err);
	}
};
