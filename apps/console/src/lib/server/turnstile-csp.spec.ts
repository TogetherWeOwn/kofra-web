import { describe, expect, it } from 'vitest';
import { TURNSTILE_ORIGIN, withTurnstile } from './turnstile-csp.js';

describe('withTurnstile', () => {
	it('allows the Turnstile script and frame and nothing else', () => {
		const csp = "default-src 'self'; script-src 'self' 'nonce-abc'; object-src 'none'";
		expect(withTurnstile(csp)).toBe(
			`default-src 'self'; script-src 'self' 'nonce-abc' ${TURNSTILE_ORIGIN}; frame-src ${TURNSTILE_ORIGIN}; object-src 'none'`
		);
	});

	it('refuses a policy it cannot extend safely', () => {
		expect(() => withTurnstile("default-src 'self'")).toThrow();
		expect(() => withTurnstile("script-src 'self'; frame-src 'none'")).toThrow();
	});
});
