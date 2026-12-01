import { describe, expect, it } from 'vitest';
import seller from '../../../../packages/billing-policy/seller-defaults.json' with { type: 'json' };
import {
	assertSellerConfig,
	hasSellerPlaceholder
} from '../../../../packages/billing-policy/seller-validation.mjs';

describe('seller identity build checks', () => {
	it('requires each value and rejects placeholder company details', () => {
		expect(() => assertSellerConfig(seller)).not.toThrow();
		for (const key of Object.keys(seller)) {
			expect(() => assertSellerConfig({ ...seller, [key]: '' })).toThrow(key);
		}
		expect(() => assertSellerConfig({ ...seller, SUPPORT_EMAIL: 'team@example.com' })).toThrow(
			'SUPPORT_EMAIL'
		);
	});

	it('finds placeholders in rendered copy and contact links', () => {
		for (const text of [
			'<p>Kofra, Inc.</p>',
			'[COMPANY LEGAL NAME]',
			'[HOSTING PROVIDER AND LOG RETENTION]',
			'{COMPANY_NAME}',
			'mailto:team@example.com'
		]) {
			expect(hasSellerPlaceholder(text)).toBe(true);
		}
		expect(hasSellerPlaceholder('Use sample-bucket in the AWS CLI example.')).toBe(false);
	});
});
