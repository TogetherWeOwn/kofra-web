import { redirect } from '@sveltejs/kit';
import { account, field, refused } from '#lib/server/account/actions.js';
import { nextPath, setSession } from '#lib/server/account/session.js';
import { afterSignIn } from '#lib/server/account/start.js';
import { chosenPlan, openSignup } from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url, locals }) => ({
	reset: url.searchParams.get('reset') === '1',
	verified: url.searchParams.get('verified') === '1',
	openSignup: openSignup(locals.selfServe)
});

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const form = await event.request.formData();
		const email = field(form, 'email').trim();
		let next = nextPath(event.url.searchParams.get('next'));
		try {
			const answer = await client.loginPassword(email, field(form, 'password'));
			setSession(event.cookies, answer.session);
			// Someone who chose a plan before confirming their email continues to payment.
			if (event.locals.selfServe?.on && chosenPlan(event.cookies))
				next = await afterSignIn(client, answer);
			else if (answer.state === 'second_step')
				redirect(303, `/two-factor?${new URLSearchParams({ next })}`);
		} catch (err) {
			// An unconfirmed address gets the same answer as a wrong password (the service never
			// says which), so the hint covers both.
			return refused(
				err,
				'/sign-in',
				{ email },
				{ invalid_email: 'email' },
				{
					invalid_credentials:
						'If you just created your account, confirm your email first (check your inbox).'
				}
			);
		}
		redirect(303, next);
	}
};
