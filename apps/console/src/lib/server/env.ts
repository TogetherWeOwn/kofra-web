// The Worker's variables, secrets and bindings. Imported only by server code that runs in
// the Workers runtime; everything that interprets them lives in config.ts, which tests import
// directly.
import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import { readConfig, type Upstream } from './config.js';

// The caller retains RPC timing. The Dynamic Worker has no telemetry pipeline
// for the HTTP span with the original storage or account path.
const privateServiceSource = `
import { WorkerEntrypoint } from 'cloudflare:workers';

export default class extends WorkerEntrypoint {
	async send(service, request, timeoutMs) {
		try {
			const upstream = this.env[service];
			if (upstream) {
				const init = { redirect: 'manual' };
				if (timeoutMs !== undefined) init.signal = AbortSignal.timeout(timeoutMs);
				return await upstream.fetch(request, init);
			}
		} catch {
			throw new Error('Private console service unavailable');
		}
		throw new Error('Private console service unavailable');
	}
}
`;

const privateServices = ['ACCOUNT', 'API', 'STORAGE'] as const;
type PrivateService = (typeof privateServices)[number];
type ReleaseBindings = Partial<Record<PrivateService, Upstream>> & {
	PRIVATE_SERVICE?: WorkerLoader;
	CONSOLE_VERSION?: { id: string };
};

async function sendPrivately(
	release: ReleaseBindings,
	service: PrivateService,
	request: Request,
	timeoutMs?: number
) {
	try {
		const version = release.CONSOLE_VERSION?.id;
		if (!release.PRIVATE_SERVICE || !version) throw new Error();
		const worker = release.PRIVATE_SERVICE.get(`kofra-console-service:${version}`, () => ({
			compatibilityDate: '2026-11-19',
			mainModule: 'service.js',
			modules: { 'service.js': privateServiceSource },
			globalOutbound: null,
			env: Object.fromEntries(
				privateServices.flatMap((name) => (release[name] ? [[name, release[name]]] : []))
			)
		}));
		const entrypoint = worker.getEntrypoint() as unknown as {
			send(service: PrivateService, request: Request, timeoutMs?: number): Promise<Response>;
		};
		return await entrypoint.send(service, request, timeoutMs);
	} catch {
		throw new Error('Private console service unavailable');
	}
}

export function config() {
	const release = env as ReleaseBindings;
	const settings = { ...env } as Record<string, unknown>;
	for (const service of privateServices) {
		if (typeof release[service]?.fetch === 'function') {
			settings[service] = {
				fetch: (request: Request) => sendPrivately(release, service, request),
				fetchWithTimeout: (request: Request, timeoutMs: number) =>
					sendPrivately(release, service, request, timeoutMs)
			} satisfies Upstream;
		}
	}
	return readConfig(settings);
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
