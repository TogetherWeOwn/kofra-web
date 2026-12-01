import { sequence, type HandleServerError } from '@sveltejs/kit/hooks';
import { siteHeaders } from '#lib/headers.js';
import { legalMarkdown } from '#lib/server/legal.js';

export const handle = sequence(siteHeaders, legalMarkdown);

export const handleError: HandleServerError = ({ kind, event }) => {
	if (kind === 'unknown')
		console.error({ event: 'request_failed', route: event.route?.id, status: 500 });
};
