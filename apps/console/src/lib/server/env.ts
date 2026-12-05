// The Worker's variables, secrets and bindings. Imported only by server code that runs in
// the Workers runtime; everything that interprets them lives in config.ts, which tests import
// directly.
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { readConfig, type Upstream } from './config.js';
import { privateUpstreams, type ReleaseBindings } from './private-service.js';

export function config() {
	return readConfig({ ...env, ...privateUpstreams(env as ReleaseBindings) });
}
export const webAnalyticsToken = () =>
	(env as { KOFRA_WEB_ANALYTICS_TOKEN?: string }).KOFRA_WEB_ANALYTICS_TOKEN;
export const workerErrors = () => (env as { WORKER_ERRORS?: AnalyticsEngineDataset }).WORKER_ERRORS;

export async function publishedLegalVersion(mode: string): Promise<string | null> {
	const settings = env as {
		LEGAL_SITE?: Upstream;
		SIGNUP_LEGAL_READY?: string;
		LEGAL_EFFECTIVE_DATE?: string;
	};
	if (mode === 'live-fake') return settings.LEGAL_EFFECTIVE_DATE ?? null;
	const site = settings.LEGAL_SITE;
	if (!site) return null;
	try {
		const response = await site.fetch(
			new Request('https://legal.internal/legal/version.json', { redirect: 'manual' })
		);
		// The previous site release has no version route. It is also unpublished.
		if (response.status === 204 || response.status === 404) return null;
		if (response.ok && settings.SIGNUP_LEGAL_READY === 'true') {
			const data = (await response.json()) as { version?: unknown };
			if (typeof data.version === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.version))
				return data.version;
		}
	} catch {
		// Leave the form closed while the site version cannot be checked.
	}
	error(503, 'Legal documents are temporarily unavailable.');
}
