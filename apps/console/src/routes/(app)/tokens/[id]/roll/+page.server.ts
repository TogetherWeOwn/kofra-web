import { resolve } from '$app/paths';
import { requireFreshStep } from '#lib/server/account/actions.js';
import { tokensPort } from '#lib/server/api-tokens.js';
import { actionFailed, loadFailed } from '#lib/server/api.js';
import type { Actions, PageServerLoad } from './$types';

function checkFresh(locals: App.Locals, id: string) {
	requireFreshStep(locals, resolve('/(app)/tokens/[id]/roll', { id }));
}

export const load: PageServerLoad = async (event) => {
	const { locals, params } = event;
	checkFresh(locals, params.id);
	const user = locals.me?.user.id ?? 'demo';
	// A native form submission renders its action result after the old
	// token has been removed. The reveal must survive a failed list request.
	const token =
		event.request.method === 'GET'
			? (await tokensPort(event).list().catch(loadFailed)).find(
					({ id, created_by }) => id === params.id && created_by === user
				)
			: null;
	return {
		token: token ?? null,
		crumbs: [{ label: 'API tokens', href: resolve('/(app)/tokens') }, { label: 'Roll token' }]
	};
};

export const actions: Actions = {
	default: async (event) => {
		checkFresh(event.locals, event.params.id);
		try {
			return { created: await tokensPort(event).roll(event.params.id), problem: undefined };
		} catch (err) {
			return actionFailed(err, { created: undefined });
		}
	}
};
