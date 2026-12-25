import { redirect, type RequestEvent } from '@sveltejs/kit';
import { account, field, refused } from '#lib/server/account/actions.js';
import { forgetWorkspaceKey, workspaceKey } from '#lib/server/account/workspace-key.js';
import { chosenPlan, defaultWorkspaceName } from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

const resumeStart = (event: Pick<RequestEvent, 'locals' | 'url'>) =>
	event.locals.selfServe?.on && event.url.searchParams.get('next') === '/start';

export const load: PageServerLoad = (event) => {
	account(event);
	const me = event.locals.me!;
	if (me.workspaces.length) {
		forgetWorkspaceKey(event.cookies);
		redirect(303, resumeStart(event) ? '/start' : '/');
	}
	return { name: defaultWorkspaceName(me.user.name), key: workspaceKey(event.cookies) };
};

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const form = await event.request.formData();
		const name = field(form, 'name').trim();
		const key = workspaceKey(event.cookies, field(form, 'key'));
		try {
			await client.createWorkspace(name, key);
			forgetWorkspaceKey(event.cookies);
		} catch (err) {
			return refused(err, resumeStart(event) ? '/welcome?next=%2Fstart' : '/welcome', { name });
		}
		if (resumeStart(event) || (event.locals.selfServe?.on && chosenPlan(event.cookies)))
			redirect(303, '/start');
		// kofra-api's fixture smoke test expects /welcome after workspace creation.
		redirect(303, event.locals.me?.user.totp ? '/' : '/welcome');
	}
};
