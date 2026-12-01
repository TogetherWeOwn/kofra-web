export const BEACON_SCRIPT = 'https://static.cloudflareinsights.com/beacon.min.js';
export const BEACON_COLLECTOR = 'https://cloudflareinsights.com';

/** @param {unknown} token */
export function validBeaconToken(token) {
	return typeof token === 'string' && /^[a-f0-9]{32}$/.test(token);
}

/** @param {unknown} token */
export function beaconTag(token) {
	if (!validBeaconToken(token)) return '';
	return `<script type="module" src="${BEACON_SCRIPT}" data-cf-beacon='{"token":"${token}"}'></script>`;
}

/**
 * Add the official beacon to Worker HTML. Path-only page URLs and SPA tracking are built into
 * the beacon. An origin-only referrer also protects query parameters in the HTTP Referer when
 * Cloudflare uses the same-origin collector.
 * @param {Response} response
 * @param {unknown} token
 */
export function withWebAnalytics(response, token) {
	const tag = beaconTag(token);
	if (
		!tag ||
		!response.body ||
		!/^text\/html(?:;|$)/i.test(response.headers.get('content-type') ?? '')
	)
		return response;

	const rewritten = new HTMLRewriter()
		.on('head', {
			element(head) {
				head.append(tag, { html: true });
			}
		})
		.transform(response);
	const headers = new Headers(rewritten.headers);
	const csp = headers.get('content-security-policy');
	if (csp) {
		headers.set(
			'content-security-policy',
			csp
				.replace(/(^|;\s*)script-src [^;]+/, `$& ${BEACON_SCRIPT}`)
				.replace(/(^|;\s*)connect-src [^;]+/, `$& ${BEACON_COLLECTOR}`)
		);
	}
	headers.set('referrer-policy', 'strict-origin');
	// Byte validators from the upstream static asset describe the original HTML.
	headers.delete('etag');
	headers.delete('content-length');
	return new Response(rewritten.body, {
		status: rewritten.status,
		statusText: rewritten.statusText,
		headers
	});
}
