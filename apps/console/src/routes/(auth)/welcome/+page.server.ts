import { redirect, type RequestEvent } from '@sveltejs/kit';
import { account, field, refused } from '#lib/server/account/actions.js';
import { chosenPlan, defaultWorkspaceName } from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

const resumeStart = (event: Pick<RequestEvent, 'locals' | 'url'>) =>
	event.locals.selfServe?.on && event.url.searchParams.get('next') === '/start';

export const load: PageServerLoad = (event) => {
	account(event);
	const me = event.locals.me!;
	if (me.workspaces.length && resumeStart(event)) redirect(303, '/start');
	if (me.workspaces.length && me.user.totp) redirect(303, '/');
	return {
		workspace: me.workspaces.length > 0,
		name: defaultWorkspaceName(me.user.name)
	};
};

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const name = field(await event.request.formData(), 'name').trim();
		try {
			await client.createWorkspace(name);
		} catch (err) {
			return refused(err, resumeStart(event) ? '/welcome?next=%2Fstart' : '/welcome', { name });
		}
		if (resumeStart(event) || (event.locals.selfServe?.on && chosenPlan(event.cookies)))
			redirect(303, '/start');
		redirect(303, event.locals.me?.user.totp ? '/' : '/welcome');
	}
};
