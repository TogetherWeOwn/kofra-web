import { describe, expect, it } from 'vitest';
import fixture from '../../../e2e/legal-config.json';
import sellerDefaults from '../../../../../packages/billing-policy/seller-defaults.json';
import billingTerms from '../../../../../packages/billing-policy/terms.json';
import {
	legalMarker,
	readLegalConfig
} from '../../../../../packages/billing-policy/legal-config.js';
import { headingId } from '#lib/blocks.js';
import { llmsFullTxt, llmsTxt, sitemapXml } from '#lib/discovery.js';
import { legalPages, twinDocument } from '#lib/registry.js';
import { legalDocument } from './legal.js';

describe('legal publishing', () => {
	it('publishes only the website privacy notice when any required value is blank', () => {
		for (const key of Object.keys(fixture).filter((key) => key !== 'DMCA_AGENT')) {
			const pages = legalPages(readLegalConfig({ ...fixture, [key]: ' ' }));
			expect(
				pages.map(({ path }) => path),
				key
			).toEqual(['/legal/privacy']);
		}
		expect(readLegalConfig({ ...fixture, BACKUP_PURGE_DAYS: '0' })).toBeNull();
		expect(readLegalConfig({ ...fixture, KEY_ERASURE_DAYS: '-2' })).toBeNull();
		expect(readLegalConfig({ ...fixture, DB_REGION: '[REGION]' })).toBeNull();
		expect(readLegalConfig({ ...fixture, LEGAL_EFFECTIVE_DATE: '2026-02-31' })).toBeNull();
		for (const render of [sitemapXml, llmsTxt, llmsFullTxt]) {
			expect(render()).not.toContain('/legal/');
		}
	});

	it('uses the public seller identity and rejects a conflicting protected value', () => {
		for (const [key, mismatch] of [
			['SELLER_LEGAL_NAME', 'Fixture Storage Company'],
			['SUPPORT_EMAIL', 'fixture@example.com']
		] as const) {
			expect(readLegalConfig(fixture)?.[key]).toBe(sellerDefaults[key]);
			expect(readLegalConfig({ ...fixture, [key]: sellerDefaults[key] })?.[key]).toBe(
				sellerDefaults[key]
			);
			expect(readLegalConfig({ ...fixture, [key]: mismatch })).toBeNull();
			expect(readLegalConfig({ ...fixture, [key]: false })).toBeNull();
		}
	});

	it('renders all three documents and their billing clauses without any placeholder', () => {
		const config = readLegalConfig(fixture)!;
		const fallback = readLegalConfig({ ...fixture, SUPPORT_EMAIL: '', DMCA_AGENT: '' });
		expect(fallback?.SUPPORT_EMAIL).toBe(sellerDefaults.SUPPORT_EMAIL);
		expect(fallback?.PRIVACY_EMAIL).toBe(fallback?.SUPPORT_EMAIL);
		expect(fallback?.DMCA_AGENT).toBe(fallback?.SUPPORT_EMAIL);
		expect(readLegalConfig({ ...fixture, DMCA_AGENT: '' })?.DMCA_AGENT).toBe(
			sellerDefaults.SUPPORT_EMAIL
		);
		expect(config.PRIVACY_EMAIL).toBe(sellerDefaults.SUPPORT_EMAIL);
		expect(
			readLegalConfig({ ...fixture, PRIVACY_EMAIL: 'privacy@example.test' })?.PRIVACY_EMAIL
		).toBe('privacy@example.test');
		const pages = legalPages(config);
		expect(pages.map((page) => page.path)).toEqual([
			'/legal/terms',
			'/legal/privacy',
			'/legal/dpa'
		]);
		for (const page of pages) {
			const markdown = twinDocument(page);
			expect(markdown).toContain(`Effective ${fixture.LEGAL_EFFECTIVE_DATE}`);
			expect(markdown).toContain(sellerDefaults.SELLER_LEGAL_NAME);
			const withoutLinks = markdown.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 $2');
			expect(withoutLinks, page.path).not.toMatch(legalMarker);
		}
		const publishedTerms = twinDocument(pages[0]!);
		expect(publishedTerms).toContain(`Disputes go to ${fixture.SELLER_VENUE}`);
		expect(publishedTerms).toContain('may bring a claim in your local courts');
		expect(publishedTerms).toContain(
			`formal legal notices (such as legal process) go by mail to ${sellerDefaults.SELLER_LEGAL_NAME}, ${fixture.SELLER_ADDRESS}`
		);
		const terms = legalDocument('terms', config)!;
		const billing = terms.blocks.findIndex(
			(block) => block.type === 'h3' && headingId(block) === 'billing'
		);
		expect(billing).toBeGreaterThan(0);
		expect(terms.blocks[billing + 1]).toEqual({
			type: 'ol',
			items: billingTerms.map(
				({ title, text }) =>
					`**${title}** ${text.replace('{BACKUP_PURGE_DAYS}', fixture.BACKUP_PURGE_DAYS)}`
			)
		});
	});
});
