import { isHttpError, isRedirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { copyright } from '../../../packages/billing-policy/seller.js';
import { withWebAnalytics } from '../../../packages/web-analytics/beacon.js';
import type { LogEvent } from '../../../packages/worker-observability/log-event.js';
import { recordRequest, requestId } from '../../../packages/worker-observability/request.js';
import { config, webAnalyticsToken, workerErrors } from '#lib/server/env.js';
import { makeHandle } from '#lib/server/handle.js';

const consoleHandle = makeHandle(config);
const copyrightHtml = copyright
	.replaceAll('&', '&amp;')
	.replaceAll('<', '&lt;')
	.replaceAll('>', '&gt;');

export const handle: Handle = async (input) => {
	const { request, route, locals } = input.event;
	locals.requestId = requestId(request);
	const started = Date.now();
	let status = 500;
	const resolve: typeof input.resolve = (event, options) =>
		input.resolve(event, {
			...options,
			transformPageChunk: ({ html, done }) => {
				const chunk = html.replace('<!-- seller-copyright -->', () => copyrightHtml);
				return options?.transformPageChunk
					? options.transformPageChunk({ html: chunk, done })
					: chunk;
			}
		});
	try {
		const response = withWebAnalytics(
			await consoleHandle({ ...input, resolve }),
			webAnalyticsToken()
		);
		status = response.status;
		return response;
	} catch (error) {
		if (isHttpError(error) || isRedirect(error)) status = error.status;
		throw error;
	} finally {
		recordRequest(request, workerErrors(), route?.id ?? 'unmatched', status, started);
	}
};

export const handleError: HandleServerError = ({ kind, event }) => {
	if (kind === 'unknown')
		console.error({
			event: 'request_failed',
			requestId: requestId(event.request),
			route: event.route?.id,
			status: 500
		} satisfies LogEvent);
};
