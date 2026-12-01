import { fail, redirect } from '@sveltejs/kit';
import { account, field, passwordFields, refused } from '#lib/server/account/actions.js';
import { AccountProblem } from '#lib/server/account/client.js';
import { publishedLegalVersion } from '#lib/server/env.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	account(event);
	const invite = Boolean(event.url.searchParams.get('invite'));
	return { invite, legalVersion: invite ? await publishedLegalVersion(event.locals.mode) : null };
};

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const form = await event.request.formData();
		const email = field(form, 'email').trim();
		const name = field(form, 'name').trim();
		const invite = event.url.searchParams.get('invite');
		try {
			if (!invite) throw new AccountProblem(403, 'signup_closed', '');
			const version = (await publishedLegalVersion(event.locals.mode)) ?? '';
			if (field(form, 'legal_version') !== version)
				return fail(409, {
					email,
					name,
					problem: { message: 'The legal documents changed. Reload this page and try again.' }
				});
			await client.signup({
				invite,
				email,
				name,
				password: field(form, 'password'),
				...(version ? { legal_version: version } : {})
			});
		} catch (err) {
			return refused(
				err,
				'/signup',
				{ email, name },
				{ ...passwordFields, invalid_email: 'email' }
			);
		}
		redirect(303, `/verify?${new URLSearchParams({ sent: '1', email })}`);
	}
};
