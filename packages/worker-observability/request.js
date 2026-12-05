const RAY = /^([0-9a-f]{16})(-[A-Z]{3})?$/;

const REQUEST_ID = 'Kofra-Request-Id';
const OPAQUE_ID = /^(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|req_[0-9a-hjkmnp-tv-z]{26})$/i;
const generated = new WeakMap();

/** @param {Request} request */
export function requestId(request) {
	const ray = request.headers.get('cf-ray') ?? '';
	if (RAY.test(ray)) return ray;
	const incoming = request.headers.get('x-request-id') ?? '';
	if (OPAQUE_ID.test(incoming)) return incoming;
	let id = generated.get(request);
	if (!id) {
		id = crypto.randomUUID();
		generated.set(request, id);
	}
	return id;
}

/**
 * Forward the generated ID into independently bundled handlers.
 * @param {Request} request
 * @param {string} id
 */
function correlated(request, id) {
	if (!generated.has(request)) return request;
	const forwarded = new Request(request);
	forwarded.headers.set('x-request-id', id);
	return forwarded;
}

/** @param {Response} response @param {string} id */
function respondWithId(response, id) {
	try {
		response.headers.set(REQUEST_ID, id);
		return response;
	} catch {
		const copy = new Response(response.body, response);
		copy.headers.set(REQUEST_ID, id);
		return copy;
	}
}

// Only validators and byte ranges are needed by the asset service. In particular,
// copying Accept or User-Agent adds their raw values to native child spans.
const ASSET_HEADERS = [
	'if-match',
	'if-modified-since',
	'if-none-match',
	'if-range',
	'if-unmodified-since',
	'range'
];

/**
 * @param {{fetch(request: Request): Promise<Response>}} assets
 * @param {ReadonlySet<string>} paths Public files from the build output.
 */
export function privateAssets(assets, paths) {
	return {
		/** @param {Request} request */
		async fetch(request) {
			const url = new URL(request.url);
			let path;
			try {
				path = decodeURIComponent(url.pathname).replace(/\/$/, '');
			} catch {
				return new Response(null, { status: 404 });
			}
			if (!paths.has(path) && !paths.has(path + '.html') && !paths.has(path + '/index.html'))
				return new Response(null, { status: 404 });
			if (request.method !== 'GET' && request.method !== 'HEAD')
				return new Response(null, { status: 405 });
			url.search = '';
			const headers = new Headers();
			for (const key of ASSET_HEADERS) {
				const value = request.headers.get(key);
				if (value !== null) headers.set(key, value);
			}
			return assets.fetch(
				new Request(url, { method: request.method, headers, redirect: request.redirect })
			);
		}
	};
}

const HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

/**
 * Overwrite native ingress fields before a request can run application code.
 * @param {{tracing?: {getActiveSpan(): {setAttributes(fields: Record<string, string | number>): void} | undefined}}} ctx
 * @param {Request} request
 * @param {string} route
 * @param {string} id
 */
export function scrubIngressSpan(ctx, request, route, id) {
	ctx.tracing?.getActiveSpan()?.setAttributes({
		'kofra.request_id': id,
		'http.route': route,
		'http.request.method': HTTP_METHODS.has(request.method) ? request.method : 'OTHER',
		'cloudflare.asn': 0,
		'geo.timezone': '',
		'geo.continent.code': '',
		'geo.country.code': '',
		'geo.locality.name': '',
		'geo.locality.region': '',
		'url.full': 'https://redacted.example.invalid/redacted',
		'url.path': '/redacted',
		'url.query': '',
		'server.address': '',
		'http.request.header.accept': '',
		'http.request.header.accept-encoding': '',
		'http.request.header.accept-language': '',
		'http.request.header.content-length': '',
		'http.request.header.content-type': '',
		'user_agent.original': '',
		'user_agent.os.name': '',
		'user_agent.os.version': '',
		'user_agent.browser.name': '',
		'user_agent.browser.major_version': '',
		'user_agent.browser.version': '',
		'user_agent.engine.name': '',
		'user_agent.engine.version': '',
		'user_agent.device.type': '',
		'user_agent.device.vendor': '',
		'user_agent.device.model': ''
	});
}

/**
 * Observe the deployed Worker's final response, including immutable redirects.
 * @param {Request} request
 * @param {Parameters<typeof scrubIngressSpan>[0]} ctx
 * @param {string} route
 * @param {(request: Request) => Response | Promise<Response>} respond
 */
export async function withRequestId(request, ctx, route, respond) {
	const id = requestId(request);
	try {
		scrubIngressSpan(ctx, request, route, id);
		return respondWithId(await respond(correlated(request, id)), id);
	} catch {
		return respondWithId(
			new Response('Internal error', { status: 500, headers: { 'cache-control': 'no-store' } }),
			id
		);
	}
}

/**
 * The caller supplies a trusted route template or fixed public path.
 * @param {Request} request
 * @param {{writeDataPoint(point: {blobs: string[], doubles: number[]}): void} | undefined} errors
 * @param {string} route
 * @param {number} status
 * @param {number} started
 */
export function recordRequest(request, errors, route, status, started) {
	console.log({
		msg: 'request',
		requestId: requestId(request),
		cfRay: RAY.exec(request.headers.get('cf-ray') ?? '')?.[1] ?? null,
		route,
		status,
		durationMs: Math.max(0, Date.now() - started)
	});

	if (status >= 400) {
		try {
			errors?.writeDataPoint({ blobs: [route], doubles: [status] });
		} catch {
			console.warn({ event: 'worker_error_counter_unavailable', requestId: requestId(request) });
		}
	}
}

/**
 * Observe the marketing Worker's final response, including assets and redirects.
 * @param {Request} request
 * @param {Parameters<typeof recordRequest>[1]} errors
 * @param {ReadonlySet<string>} routes
 * @param {Parameters<typeof scrubIngressSpan>[0]} ctx
 * @param {(url: URL, request: Request) => Response | Promise<Response>} respond
 */
export async function observeSiteRequest(request, errors, routes, ctx, respond) {
	const started = Date.now();
	const url = new URL(request.url);
	const route = routes.has(url.pathname) ? url.pathname : 'unmatched';
	const response = await withRequestId(request, ctx, route, (forwarded) => respond(url, forwarded));
	recordRequest(request, errors, route, response.status, started);
	return response;
}
