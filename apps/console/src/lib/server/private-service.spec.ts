import { describe, expect, it, vi } from 'vitest';
import {
	outboundSource,
	PRIVATE_TIMEOUT,
	privateServiceSource,
	privateUpstreams
} from './private-service.js';
import { mapStorage } from './tenant0/api.js';

type Fetch = (request: Request, init?: RequestInit) => Promise<Response>;
type Entrypoint = {
	send(service: string, request: Request, timeoutMs?: number): Promise<Response>;
};

async function loadEntrypoint(code = privateServiceSource) {
	const runtimeImport = "import { WorkerEntrypoint } from 'cloudflare:workers';";
	expect(code).toContain(runtimeImport);
	const source = code.replace(
		runtimeImport,
		'class WorkerEntrypoint { constructor(ctx, env) { this.env = env; } }'
	);
	const mod = (await import(
		/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(source)}`
	)) as { default: new (ctx: unknown, env: Record<string, { fetch: Fetch }>) => Entrypoint };
	return mod.default;
}

async function release(storage: Fetch) {
	const Service = await loadEntrypoint();
	const STORAGE = { fetch: storage };
	return privateUpstreams({
		STORAGE,
		CONSOLE_VERSION: { id: 'v-test' },
		PRIVATE_SERVICE: {
			get: (_name, load) => {
				const code = load() as { env: Record<string, { fetch: Fetch }> };
				return { getEntrypoint: () => new Service(null, code.env) } as never;
			}
		}
	});
}

const request = () => new Request('https://storage.example.test/');
const hang: Fetch = (_request, init) =>
	new Promise((_resolve, reject) =>
		init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
	);

describe('private service', () => {
	it('makes the deadline next to the real fetch, and only when one is given', async () => {
		const storage = vi.fn<Fetch>(async () => new Response(null, { status: 204 }));
		const { STORAGE } = await release(storage);
		expect(STORAGE?.fetchWithTimeout).toBeTypeOf('function');

		await STORAGE?.fetchWithTimeout?.(request(), 20_000);
		await STORAGE?.fetch(request());

		const [timed, untimed] = storage.mock.calls.map(([, init]) => init);
		expect(timed?.signal).toBeInstanceOf(AbortSignal);
		expect(timed?.redirect).toBe('manual');
		expect(untimed?.signal).toBeUndefined();
	});

	it('reports a missed deadline as a timeout, which storage errors map to a retryable 503', async () => {
		const { STORAGE } = await release(hang);
		const err = await STORAGE?.fetchWithTimeout?.(request(), 5).catch((e: unknown) => e);

		expect(err).toMatchObject({ name: 'TimeoutError' });
		expect(String(err)).not.toContain(PRIVATE_TIMEOUT);
		expect(mapStorage(err).code).toBe('service_unavailable');
	});

	it('keeps other failures generic', async () => {
		const { STORAGE } = await release(async () => {
			throw new Error('upstream detail: secret-host.internal');
		});
		const err = await STORAGE?.fetchWithTimeout?.(request(), 20_000).catch((e: unknown) => e);

		expect(err).toBeInstanceOf(Error);
		expect((err as Error).name).toBe('Error');
		expect((err as Error).message).toBe('Private console service unavailable');
		expect(mapStorage(err).code).toBe('internal_error');
	});

	it('gives storage links a Worker without service bindings, and the services one without a way out', async () => {
		const loaded: Record<string, { env?: object; globalOutbound?: null }> = {};
		const Outbound = (await loadEntrypoint(outboundSource)) as unknown as new () => object;
		const upstreams = privateUpstreams({
			STORAGE: { fetch: async () => new Response() },
			CONSOLE_VERSION: { id: 'v-test' },
			PRIVATE_SERVICE: {
				get: (name, load) => {
					loaded[name!] = load() as (typeof loaded)[string];
					return { getEntrypoint: () => new Outbound() } as never;
				}
			}
		});
		const link = 'https://storage.example.test/file?X-Amz-Signature=secret';
		vi.stubGlobal('fetch', async () => {
			throw new Error(`cannot reach ${link}`);
		});
		const err = await upstreams.OUTBOUND!.fetch(new Request(link)).catch((e: unknown) => e);
		vi.unstubAllGlobals();
		expect(String(err)).not.toContain('secret');
		await upstreams.STORAGE!.fetch(request()).catch(() => {});

		expect(loaded['kofra-console-outbound:v-test']).not.toHaveProperty('env');
		expect(loaded['kofra-console-service:v-test']).toHaveProperty('globalOutbound', null);
	});
});
