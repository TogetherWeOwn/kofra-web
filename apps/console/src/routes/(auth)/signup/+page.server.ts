import { fail, redirect } from '@sveltejs/kit';
import { account, field, passwordFields, refused } from '#lib/server/account/actions.js';
import { AccountProblem } from '#lib/server/account/client.js';
import { setSession } from '#lib/server/account/session.js';
import { afterSignIn } from '#lib/server/account/start.js';
import { publishedLegalVersion } from '#lib/server/env.js';
import { isFixtureAddress, planId, setPlan } from '#lib/server/self-serve.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	account(event);
	const invite = Boolean(event.url.searchParams.get('invite'));
	const selfServe = event.locals.selfServe;
	// Open sign-up (no invite) exists only on the self-serve path, and only with the
	// Turnstile challenge, which the API requires for it (unset while sign-up is invite-only).
	const open = !invite && selfServe?.on === true && Boolean(selfServe.turnstileSiteKey);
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
			const openSignup = selfServe && Boolean(event.locals.selfServe?.turnstileSiteKey);
			if (!invite && !openSignup) throw new AccountProblem(403, 'signup_closed', '');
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
		if (selfServe) {
			if (plan) setPlan(event.cookies, plan);
			// An operator-invited test account is confirmed at creation and goes straight on to
			// payment. Every other address goes to the confirmation page exactly as before,
			// with no sign-in attempt, so the answer never shows whether it had an account.
			if (isFixtureAddress(email)) {
				let next: string | null;
				try {
					const answer = await client.loginPassword(email, password);
					setSession(event.cookies, answer.session);
					next = await afterSignIn(client, answer);
				} catch {
					next = null;
				}
				if (next) redirect(303, next);
			}
		}
		redirect(303, `/verify?${new URLSearchParams({ sent: '1', email })}`);
	}
};
