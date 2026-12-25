import type { LogEvent } from '../../../../../../packages/worker-observability/log-event.js';
import { requestId } from '../../../../../../packages/worker-observability/request.js';
// SvelteKit rejects cross-origin form posts before this runs (CSRF origin check).
import { error, redirect } from '@sveltejs/kit';
import { env, waitUntil } from 'cloudflare:workers';
import {
	clientKey,
	join,
	normaliseEmail,
	readWaitlistForm,
	verifyTurnstile
} from '#lib/server/waitlist.js';
import { waitlistRuntime, type WaitlistEnv } from '#lib/server/waitlist-env.js';

export const prerender = false;
const MAX_BODY = 8 * 1024;

export async function POST({ request, url }) {
	const rt = waitlistRuntime(env as WaitlistEnv);
	if (!rt) error(404, 'Not found');
	const ip = request.headers.get('cf-connecting-ip');
	const { success } = await rt.rate.limit({ key: `join:${clientKey(ip)}` });
	if (!success) redirect(303, '/early-access/try-again');
	const form = await readWaitlistForm(request, MAX_BODY);
	if (!form) redirect(303, '/early-access/try-again');
	const human = await verifyTurnstile(form.get('cf-turnstile-response'), {
		secret: rt.turnstileSecret,
		ip,
		hostname: url.hostname
	});
	if (!human) redirect(303, '/early-access/try-again');
	const email = normaliseEmail(form.get('email'));
	if (!email) redirect(303, '/early-access/try-again');
	const id = requestId(request);
	waitUntil(
		join(email, `${url.origin}/early-access/confirm`, rt.deps, id).then(
			() => undefined,
			() => console.error({ event: 'waitlist_signup_failed', requestId: id } satisfies LogEvent)
		)
	);
	redirect(303, '/early-access/sent');
}
