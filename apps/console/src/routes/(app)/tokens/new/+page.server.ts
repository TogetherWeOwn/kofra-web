import { resolve } from '$app/paths';
import { fail } from '@sveltejs/kit';
import { field, requireFreshStep } from '#lib/server/account/actions.js';
import { tokensPort } from '#lib/server/api-tokens.js';
import { actionFailed, loadFailed } from '#lib/server/api.js';
import { scopeGroups } from '#lib/token-scopes.js';
import type { Actions, PageServerLoad } from './$types';

const scopeNames = new Set(scopeGroups.flatMap(({ scopes }) => Object.keys(scopes)));
// The API's longest lifetime is 1,000 days (`TokenLifetimeDays`); no token is unlimited.
const expiries = ['30', '90', '365', '1000'];

function checkFresh(locals: App.Locals, roll: string | null) {
	const path = roll === null ? '/tokens/new' : `/tokens/new?${new URLSearchParams({ roll })}`;
	requireFreshStep(locals, path);
}

export const load: PageServerLoad = async (event) => {
	const roll = event.url.searchParams.get('roll');
	checkFresh(event.locals, roll);
	const port = tokensPort(event);
	// A native form submission can render the action result after replacing
	// the token. Only the initial view needs to look up its name.
	const user = event.locals.me?.user.id ?? 'demo';
	const now = Date.now();
	const target =
		roll !== null && event.request.method === 'GET'
			? (await port.list().catch(loadFailed)).find(
					({ id, created_by, expires_at }) =>
						id === roll &&
						created_by === user &&
						(expires_at === null || Date.parse(expires_at) > now)
				)
			: null;
	return {
		rolling: roll !== null,
		name: target?.name ?? null,
		scopeGroups: roll === null ? scopeGroups : [],
		crumbs: [
			{ label: 'API tokens', href: resolve('/(app)/tokens') },
			{ label: roll === null ? 'Create token' : 'Roll token' }
		]
	};
};

export const actions: Actions = {
	default: async (event) => {
		const roll = event.url.searchParams.get('roll');
		checkFresh(event.locals, roll);
		const port = tokensPort(event);
		if (roll !== null) {
			try {
				return { created: await port.roll(roll) };
			} catch (err) {
				return actionFailed(err, { input: undefined, field: undefined });
			}
		}
		const form = await event.request.formData();
		const name = field(form, 'name').trim();
		const scopes = [...new Set(form.getAll('scopes').map(String))];
		const buckets = field(form, 'buckets');
		const addresses = field(form, 'addresses');
		const expiry = field(form, 'expiry');
		const input = { name, scopes, buckets, addresses, expiry };
		if (!name) return fail(422, { input, field: 'name', problem: { message: 'Enter a name.' } });
		if (!scopes.length || scopes.some((scope) => !scopeNames.has(scope)))
			return fail(422, {
				input,
				field: 'scopes',
				problem: { message: 'Choose at least one listed scope.' }
			});
		if (!expiries.includes(expiry))
			return fail(422, {
				input,
				field: 'expiry',
				problem: { message: 'Choose when the token expires.' }
			});
		const bucketList = buckets
			.split(',')
			.map((bucket) => bucket.trim())
			.filter(Boolean);
		const ipList = addresses
			.split(/\r?\n/)
			.map((address) => address.trim())
			.filter(Boolean);
		try {
			const created = await port.create({
				name,
				scopes,
				buckets: bucketList.length ? bucketList : undefined,
				allowed_ips: ipList.length ? ipList : undefined,
				expires_in_days: Number(expiry)
			});
			return { created };
		} catch (err) {
			// A refusal from the API goes back to the form with what was entered.
			return actionFailed(err, { input });
		}
	}
};
