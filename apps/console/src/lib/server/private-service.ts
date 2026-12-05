// The private hop to the account, API and storage services. Kept apart from env.ts (which
// imports the Workers runtime) so tests can run the entrypoint and the caller.
import type { Upstream } from './config.js';

/** What the entrypoint throws when a call passes its deadline; the caller turns it back. */
export const PRIVATE_TIMEOUT = 'Private console service timed out';

// Runs in a Dynamic Worker. A signal cannot cross RPC, so the deadline arrives as a number
// and the signal is made here, next to the real fetch. Errors stay generic so no upstream
// detail leaks, apart from a timeout, which callers report as a retryable 503.
// The caller retains RPC timing. The Dynamic Worker has no telemetry pipeline
// for the HTTP span with the original storage or account path.
export const privateServiceSource = `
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
		} catch (e) {
			if (e?.name === 'TimeoutError') throw new Error(${JSON.stringify(PRIVATE_TIMEOUT)});
			throw new Error('Private console service unavailable');
		}
		throw new Error('Private console service unavailable');
	}
}
`;

export const privateServices = ['ACCOUNT', 'API', 'STORAGE'] as const;
type PrivateService = (typeof privateServices)[number];
export type ReleaseBindings = Partial<Record<PrivateService, Upstream>> & {
	PRIVATE_SERVICE?: Pick<WorkerLoader, 'get'>;
	CONSOLE_VERSION?: { id: string };
};

async function sendPrivately(
	release: ReleaseBindings,
	service: PrivateService,
	request: Request,
	timeoutMs?: number
) {
	let timedOut: boolean;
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
	} catch (e) {
		// RPC keeps an error's message but not its name: restore the timeout so storage
		// errors map it to a retryable 503 (tenant0/api.ts, tenant0/files.ts). Anything else
		// stays generic, without the original as its cause.
		timedOut = e instanceof Error && e.message.includes(PRIVATE_TIMEOUT);
	}
	if (timedOut)
		throw Object.assign(new Error('Storage did not answer in time'), { name: 'TimeoutError' });
	throw new Error('Private console service unavailable');
}

/** Upstreams that reach each bound private service through the private entrypoint. */
export function privateUpstreams(release: ReleaseBindings): Partial<Record<string, Upstream>> {
	const upstreams: Partial<Record<string, Upstream>> = {};
	for (const service of privateServices) {
		if (typeof release[service]?.fetch === 'function') {
			upstreams[service] = {
				fetch: (request: Request) => sendPrivately(release, service, request),
				fetchWithTimeout: (request: Request, timeoutMs: number) =>
					sendPrivately(release, service, request, timeoutMs)
			} satisfies Upstream;
		}
	}
	return upstreams;
}
