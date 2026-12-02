import { describe, expect, it } from 'vitest';
import { readCheckout } from './checkout.js';

const form = (fields: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};
const ok = {
	plan: 'storage',
	terms_revision: 'a'.repeat(64),
	tax_region: 'EU',
	renewal: 'yes'
};

describe('readCheckout', () => {
	it('reads the selection the API expects', () => {
		expect(readCheckout(form({ ...ok, start_now: 'yes' }))).toEqual({
			plan: 'storage',
			terms_revision: 'a'.repeat(64),
			tax_region: 'EU',
			auto_renew_consent: true,
			start_now: true
		});
		expect(readCheckout(form(ok))?.start_now).toBe(false);
	});

	it.each([
		['no renewal consent', { ...ok, renewal: '' }],
		['an unknown region', { ...ok, tax_region: 'US' }],
		['a malformed revision', { ...ok, terms_revision: 'abc' }],
		['no plan', { ...ok, plan: '' }],
		['a long plan', { ...ok, plan: 'p'.repeat(41) }]
	])('refuses %s', (_, fields) => {
		expect(readCheckout(form(fields))).toBeNull();
	});
});
