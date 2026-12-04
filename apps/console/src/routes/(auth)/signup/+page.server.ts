import { fail, redirect } from '@sveltejs/kit';
import { account, field, passwordFields, refused } from '#lib/server/account/actions.js';
import { AccountProblem } from '#lib/server/account/client.js';
import { setSession } from '#lib/server/account/session.js';
import { afterSignIn } from '#lib/server/account/start.js';
import { publishedLegalVersion } from '#lib/server/env.js';
import { openSignup, planId, setPlan } from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	account(event);
	const invite = Boolean(event.url.searchParams.get('invite'));
	const selfServe = event.locals.selfServe;
	// Open sign-up (no invite) exists only on the self-serve path, and only with the
	// Turnstile challenge, which the API requires for it (unset while sign-up is invite-only).
	const open = !invite && openSignup(selfServe);
	return {
		invite,
		open,
		plan: selfServe?.on ? planId(event.url.searchParams.get('plan')) : null,
		turnstileSiteKey: open ? selfServe!.turnstileSiteKey : null,
		legalVersion: invite || open ? await publishedLegalVersion(event.locals.mode) : null
	};
};

export const actions: Actions = {
	default: async (event) => {
		const client = account(event);
		const form = await event.request.formData();
		const email = field(form, 'email').trim();
		const name = field(form, 'name').trim();
		const invite = event.url.searchParams.get('invite');
		const selfServe = event.locals.selfServe?.on === true;
		const plan = selfServe ? planId(field(form, 'plan')) : null;
		const password = field(form, 'password');
		try {
			if (!invite && !openSignup(event.locals.selfServe))
				throw new AccountProblem(403, 'signup_closed', '');
			const version = (await publishedLegalVersion(event.locals.mode)) ?? '';
			if (field(form, 'legal_version') !== version)
				return fail(409, {
					email,
					name,
					problem: { message: 'The legal documents changed. Reload this page and try again.' }
				});
			const turnstile = field(form, 'cf-turnstile-response');
			await client.signup({
				...(invite ? { invite } : {}),
				email,
				name,
				password,
				...(version ? { legal_version: version } : {}),
				...(!invite && turnstile ? { turnstile: turnstile.slice(0, 2048) } : {})
			});
		} catch (err) {
			return refused(
				err,
				'/signup',
				{ email, name },
				{ ...passwordFields, invalid_email: 'email' }
			);
		}
		if (selfServe && plan) setPlan(event.cookies, plan);
		// An invite for exactly this address stands in for the confirmation link, so the account
		// is confirmed at creation and goes straight on. Every other sign-up goes to the
		// confirmation page with no sign-in attempt, so the answer never shows whether the address
		// had an account; a sign-in that fails here (an existing account) ends the same way.
		if (invite) {
			let next: string | null;
			try {
				const answer = await client.loginPassword(email, password);
				setSession(event.cookies, answer.session);
				next = selfServe ? await afterSignIn(client, answer) : '/';
			} catch {
				next = null;
			}
			if (next) redirect(303, next);
		}
		redirect(303, `/verify?${new URLSearchParams({ sent: '1', email })}`);
	}
};
