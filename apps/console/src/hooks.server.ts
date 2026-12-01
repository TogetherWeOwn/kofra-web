import { env } from 'cloudflare:workers';
import type { Handle } from '@sveltejs/kit/hooks';
import { withWebAnalytics } from '../../../packages/web-analytics/beacon.js';
import { config } from '#lib/server/env.js';
import { makeHandle } from '#lib/server/handle.js';

const consoleHandle = makeHandle(config);

export const handle: Handle = async (input) =>
	withWebAnalytics(
		await consoleHandle(input),
		(env as { KOFRA_WEB_ANALYTICS_TOKEN?: string }).KOFRA_WEB_ANALYTICS_TOKEN
	);
