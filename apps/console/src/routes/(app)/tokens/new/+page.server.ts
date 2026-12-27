import { resolve } from '$app/paths';
import { fail } from '@sveltejs/kit';
import { field, requireFreshStep } from '#lib/server/account/actions.js';
import { tokensPort } from '#lib/server/api-tokens.js';
import { actionFailed, loadFailed } from '#lib/server/api.js';
import { scopeGroups } from '#lib/token-scopes.js';
import type { Actions, PageServerLoad } from './$types';

const scopeNames = new Set(scopeGroups.flatMap(({ scopes }) => Object.keys(scopes)));
const expiries = { '30': 30, '90': 90, '365': 365, '1000': 1000 } as const;

function checkFresh(locals: App.Locals, roll: string | null) {
	const path = roll === null ? '/tokens/new' : `/tokens/new?${new URLSearchParams({ roll })}`;
	requireFreshStep(locals, path);
}

export const load: PageServerLoad = async (event) => {
	const roll = event.url.searchParams.get('roll');
	checkFresh(event.locals, roll);
	const port = tokensPort(event);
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
		idempotencyKey: roll === null ? port.creationKey() : null,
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
		const key = field(form, 'idempotencyKey');
		const name = field(form, 'name').trim();
		const scopes = [...new Set(form.getAll('scopes').map(String))];
		const buckets = field(form, 'buckets');
		const addresses = field(form, 'addresses');
		const expiry = field(form, 'expiry');
		const input = { name, scopes, buckets, addresses, expiry };
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key))
			return fail(422, { input, problem: { message: 'Reload the page and try again.' } });
		if (!name) return fail(422, { input, field: 'name', problem: { message: 'Enter a name.' } });
		if (!scopes.length || scopes.some((scope) => !scopeNames.has(scope)))
			return fail(422, {
				input,
				field: 'scopes',
				problem: { message: 'Choose at least one listed scope.' }
			});
		if (!Object.hasOwn(expiries, expiry))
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
			const created = await port.create(
				{
					name,
					scopes,
					buckets: bucketList.length ? bucketList : undefined,
					allowed_ips: ipList.length ? ipList : undefined,
					expires_in_days: expiries[expiry as keyof typeof expiries]
				},
				key
			);
			return { created };
		} catch (err) {
			return actionFailed(err, { input });
		}
	}
};
