import { resolve } from '$app/paths';
import { hasFreshStep, requireFreshStep } from '#lib/server/account/actions.js';
import { fail } from '@sveltejs/kit';
import { paginate } from '@kofra/api';
import { grantsFromForm } from '#lib/grants.js';
import { actionFailed, loadFailed } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

async function bucketNames(locals: App.Locals) {
	const names: string[] = [];
	const list = (a: { limit?: number; cursor?: string }) => locals.api.buckets.list(a);
	for await (const b of paginate(list, { limit: 200 })) names.push(b.name);
	if (locals.files.otherBuckets)
		for (const b of await locals.files.otherBuckets()) names.push(b.name);
	return [...new Set(names)].sort();
}

async function bucketChoices(locals: App.Locals, url: URL) {
	const names = await bucketNames(locals);
	const requested = url.searchParams.get('bucket');
	const bucket = requested && names.includes(requested) ? requested : null;
	return {
		bucket,
		buckets: bucket ? [bucket] : names,
		next: bucket ? `${url.pathname}?${new URLSearchParams({ bucket })}` : url.pathname
	};
}

export const load: PageServerLoad = async ({ locals, url }) => {
	try {
		return {
			...(await bucketChoices(locals, url)),
			writeNeedsStep: !hasFreshStep(locals),
			crumbs: [
				{ label: 'Access keys', href: resolve('/(app)/keys') },
				{ label: 'Create access key' }
			]
		};
	} catch (err) {
		loadFailed(err);
	}
};

export const actions: Actions = {
	default: async ({ locals, request, url }) => {
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		let choices;
		try {
			choices = await bucketChoices(locals, url);
		} catch (err) {
			return actionFailed(err, { name });
		}
		const grants = grantsFromForm(form, choices.buckets);
		if (grants.some((g) => g.access !== 'read')) requireFreshStep(locals, choices.next);
		const chosen = Object.fromEntries(grants.map((g) => [g.bucket, g.access]));
		if (name.length > 64) return fail(400, { name, chosen, invalid: 'name' as const });
		if (grants.length === 0) return fail(400, { name, chosen, invalid: 'grants' as const });
		try {
			const key = await locals.api.keys.create({ body: { ...(name ? { name } : {}), grants } });
			return {
				created: {
					id: key.id,
					name: key.name,
					grants: key.grants,
					secret: key.secret_access_key,
					endpoint: key.s3_endpoint
				}
			};
		} catch (err) {
			return actionFailed(err, { name, chosen });
		}
	}
};
