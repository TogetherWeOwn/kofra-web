import type { Upstream } from './config.js';

export const PRIVATE_TIMEOUT = 'Private console service timed out';

// A signal cannot cross RPC, so the deadline arrives as a number and the signal is made
// here, next to the real fetch. The caller retains RPC timing. The Dynamic Worker has no
// telemetry pipeline for the HTTP span with the original storage or account path.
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

/**
 * Requests to storage links the API signed, which are credentials in themselves. A Dynamic
 * Worker of its own, so the one that holds the service bindings keeps no way out to the network.
 */
export const outboundSource = `
import { WorkerEntrypoint } from 'cloudflare:workers';

export default class extends WorkerEntrypoint {
	async send(request, timeoutMs) {
		try {
			const init = { redirect: 'manual' };
			if (timeoutMs !== undefined) init.signal = AbortSignal.timeout(timeoutMs);
			return await fetch(request, init);
		} catch (e) {
			if (e?.name === 'TimeoutError') throw new Error(${JSON.stringify(PRIVATE_TIMEOUT)});
			throw new Error('Storage unavailable');
		}
	}
}
`;

export const privateServices = ['ACCOUNT', 'API', 'STORAGE'] as const;
type PrivateService = (typeof privateServices)[number];
export type ReleaseBindings = Partial<Record<PrivateService, Upstream>> & {
	PRIVATE_SERVICE?: Pick<WorkerLoader, 'get'>;
	CONSOLE_VERSION?: { id: string };
};

/** Errors stay generic: the original may name a storage or account path. */
async function generic(send: () => Promise<Response>) {
	let timedOut: boolean;
	try {
		return await send();
	} catch (e) {
		timedOut = e instanceof Error && e.message.includes(PRIVATE_TIMEOUT);
	}
	if (timedOut)
		throw Object.assign(new Error('Storage did not answer in time'), { name: 'TimeoutError' });
	throw new Error('Private console service unavailable');
}

function sendPrivately(
	release: ReleaseBindings,
	service: PrivateService,
	request: Request,
	timeoutMs?: number
) {
	return generic(() => {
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
		return entrypoint.send(service, request, timeoutMs);
	});
}

function sendOut(release: ReleaseBindings, request: Request, timeoutMs?: number) {
	return generic(() => {
		const version = release.CONSOLE_VERSION?.id;
		if (!release.PRIVATE_SERVICE || !version) throw new Error();
		const worker = release.PRIVATE_SERVICE.get(`kofra-console-outbound:${version}`, () => ({
			compatibilityDate: '2026-11-19',
			mainModule: 'outbound.js',
			modules: { 'outbound.js': outboundSource }
		}));
		const entrypoint = worker.getEntrypoint() as unknown as {
			send(request: Request, timeoutMs?: number): Promise<Response>;
		};
		return entrypoint.send(request, timeoutMs);
	});
}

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
	if (release.PRIVATE_SERVICE)
		upstreams.OUTBOUND = {
			fetch: (request: Request) => sendOut(release, request),
			fetchWithTimeout: (request: Request, timeoutMs: number) =>
				sendOut(release, request, timeoutMs)
		} satisfies Upstream;
	return upstreams;
}
