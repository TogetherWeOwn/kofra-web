import { redirect, type RequestEvent } from '@sveltejs/kit';
import { account, field, refused } from '#lib/server/account/actions.js';
import { FIRST_WORKSPACE_KEY } from '#lib/server/account/client.js';
import { chosenPlan, defaultWorkspaceName } from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

const resumeStart = (event: Pick<RequestEvent, 'locals' | 'url'>) =>
	event.locals.selfServe?.on && event.url.searchParams.get('next') === '/start';

export const load: PageServerLoad = (event) => {
	account(event);
	const me = event.locals.me!;
	if (me.workspaces.length) redirect(303, resumeStart(event) ? '/start' : '/');
	return { name: defaultWorkspaceName(me.user.name) };
};

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const name = field(await event.request.formData(), 'name').trim();
		try {
			await client.createWorkspace(name, FIRST_WORKSPACE_KEY);
		} catch (err) {
			return refused(err, resumeStart(event) ? '/welcome?next=%2Fstart' : '/welcome', { name });
		}
		if (resumeStart(event) || (event.locals.selfServe?.on && chosenPlan(event.cookies)))
			redirect(303, '/start');
		// kofra-api's fixture smoke test expects /welcome after workspace creation.
		redirect(303, event.locals.me?.user.totp ? '/' : '/welcome');
	}
};
