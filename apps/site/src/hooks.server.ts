import type { HandleServerError } from '@sveltejs/kit/hooks';
import { siteHeaders } from '#lib/headers.js';

export const handle = siteHeaders;

export const handleError: HandleServerError = ({ kind, event }) => {
	if (kind === 'unknown')
		console.error({ event: 'request_failed', route: event.route?.id, status: 500 });
};
