import { redirect } from '@sveltejs/kit';
import { RESULTS, type WaitlistResult } from '#lib/pages/waitlist.js';
import { SIGNUP_OPEN } from '#lib/site.js';

export const prerender = !SIGNUP_OPEN;
export const entries = () =>
	(Object.keys(RESULTS) as WaitlistResult[]).map((result) => ({ result }));

export function load({ params }) {
	if (SIGNUP_OPEN) redirect(302, '/early-access');
	return { result: params.result as WaitlistResult };
}
