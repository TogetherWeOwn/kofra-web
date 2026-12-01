const RAY = /^([0-9a-f]{16})(-[A-Z]{3})?$/;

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
		cfRay: RAY.exec(request.headers.get('cf-ray') ?? '')?.[1] ?? null,
		route,
		status,
		durationMs: Math.max(0, Date.now() - started)
	});

	if (status >= 400) {
		try {
			errors?.writeDataPoint({ blobs: [route], doubles: [status] });
		} catch {
			console.warn('Worker error counter unavailable');
		}
	}
}

/**
 * Observe the marketing Worker's final response, including assets and redirects.
 * @param {Request} request
 * @param {Parameters<typeof recordRequest>[1]} errors
 * @param {ReadonlySet<string>} routes
 * @param {(url: URL) => Response | Promise<Response>} respond
 */
export async function observeSiteRequest(request, errors, routes, respond) {
	const started = Date.now();
	const url = new URL(request.url);
	const route = routes.has(url.pathname) ? url.pathname : 'unmatched';
	let status = 500;
	try {
		const response = await respond(url);
		status = response.status;
		return response;
	} catch {
		throw new Error('Site request failed');
	} finally {
		recordRequest(request, errors, route, status, started);
	}
}
