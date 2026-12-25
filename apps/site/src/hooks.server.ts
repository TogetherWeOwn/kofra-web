import { sequence, type HandleServerError } from '@sveltejs/kit/hooks';
import type { LogEvent } from '../../../packages/worker-observability/log-event.js';
import { requestId } from '../../../packages/worker-observability/request.js';
import { siteHeaders } from '#lib/headers.js';
import { legalMarkdown } from '#lib/server/legal.js';

export const handle = sequence(siteHeaders, legalMarkdown);

export const handleError: HandleServerError = ({ kind, event }) => {
	if (kind === 'unknown')
		console.error({
			event: 'request_failed',
			requestId: requestId(event.request),
			route: event.route?.id,
			status: 500
		} satisfies LogEvent);
};
