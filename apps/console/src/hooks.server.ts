import { isHttpError, isRedirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { withWebAnalytics } from '../../../packages/web-analytics/beacon.js';
import { recordRequest } from '../../../packages/worker-observability/request.js';
import { config, webAnalyticsToken } from '#lib/server/env.js';
import { makeHandle } from '#lib/server/handle.js';

const consoleHandle = makeHandle(config);

export const handle: Handle = async (input) => {
	const { request, platform, route } = input.event;
	const started = Date.now();
	let status = 500;
	try {
		const response = withWebAnalytics(await consoleHandle(input), webAnalyticsToken());
		status = response.status;
		return response;
	} catch (error) {
		if (isHttpError(error) || isRedirect(error)) status = error.status;
		throw error;
	} finally {
		recordRequest(request, platform?.env?.WORKER_ERRORS, route?.id ?? 'unmatched', status, started);
	}
};

export const handleError: HandleServerError = ({ kind, event }) => {
	if (kind === 'unknown')
		console.error({ event: 'request_failed', route: event.route?.id, status: 500 });
};
