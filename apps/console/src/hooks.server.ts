import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { withWebAnalytics } from '../../../packages/web-analytics/beacon.js';
import { config, webAnalyticsToken } from '#lib/server/env.js';
import { makeHandle } from '#lib/server/handle.js';

const consoleHandle = makeHandle(config);

export const handle: Handle = async (input) => {
	const response = await consoleHandle(input);
	if (response.status >= 400) {
		try {
			input.event.platform?.env?.WORKER_ERRORS?.writeDataPoint({
				blobs: [input.event.route?.id ?? 'unmatched'],
				doubles: [response.status]
			});
		} catch {
			console.warn('Worker error counter unavailable');
		}
	}
	return withWebAnalytics(response, webAnalyticsToken());
};

export const handleError: HandleServerError = ({ kind, event }) => {
	if (kind === 'unknown')
		console.error({ event: 'request_failed', route: event.route?.id, status: 500 });
};
