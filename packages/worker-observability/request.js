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
