import { redirect } from '@sveltejs/kit';
import { account, field, refused } from '#lib/server/account/actions.js';
import { setSession, twoFactorDestination } from '#lib/server/account/session.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const recoveryMode = (event: RequestEvent) =>
	!event.locals.me?.user.totp || event.url.searchParams.get('recovery') === '1';

export const load: PageServerLoad = (event) => {
	account(event);
	const next = twoFactorDestination(event.url);
	if (event.locals.me?.needs !== 'second_step') redirect(303, next);
	return {
		passkeys: event.locals.me.user.passkeys,
		totp: event.locals.me.user.totp,
		recovery: recoveryMode(event),
		next
	};
};

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const form = await event.request.formData();
		const recovery = recoveryMode(event);
		const code = field(form, 'code').trim();
		try {
			const answer = await (recovery ? client.loginRecovery(code) : client.loginTotp(code));
			setSession(event.cookies, answer.session);
		} catch (err) {
			return refused(err, '/two-factor', {}, { code_invalid: 'code' });
		}
		redirect(303, twoFactorDestination(event.url));
	}
};
