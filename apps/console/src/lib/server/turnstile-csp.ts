export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

export function withTurnstile(csp: string): string {
	const directives = csp
		.split(';')
		.map((d) => d.trim())
		.filter(Boolean);
	const names = directives.map((d) => d.split(/\s+/)[0]);
	const script = names.indexOf('script-src');
	if (script < 0) throw new Error('CSP has no script-src directive');
	if (names.includes('frame-src') || names.includes('child-src'))
		throw new Error('CSP already sets frame-src or child-src; review the Turnstile override');
	directives[script] += ` ${TURNSTILE_ORIGIN}`;
	directives.splice(script + 1, 0, `frame-src ${TURNSTILE_ORIGIN}`);
	return directives.join('; ');
}
