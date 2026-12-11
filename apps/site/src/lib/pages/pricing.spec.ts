import { describe, expect, it } from 'vitest';
import type { PriceList } from '#lib/server/plans.js';
import { FAQ_PRICING } from '#lib/content.js';
import { livePricingFaq, planCards, usd } from './pricing.js';

const list: PriceList = {
	currency: 'usd',
	download_multiple: 3,
	extra_per_gb: 0.01,
	plans: [
		{
			id: 'storage',
			label: 'Storage',
			amount: 6,
			first_term_amount: null,
			minimum_monthly: 1,
			founders_spots_left: null,
			interval: 'month',
			interval_count: 1,
			capacity_tb: null,
			downloads_tb: null
		},
		{
			id: 'founders',
			label: 'Founders',
			amount: 54,
			first_term_amount: 40.5,
			minimum_monthly: null,
			founders_spots_left: 1,
			interval: 'month',
			interval_count: 1,
			capacity_tb: 10,
			downloads_tb: 30
		}
	]
};

describe('planCards', () => {
	const [usage, capacity] = planCards(list, (p) => ({
		label: `Choose ${p.label}`,
		href: `/x?plan=${p.id}`
	}));

	it('prices a usage plan per TB with its minimum and download allowance', () => {
		expect(usage!).toMatchObject({
			id: 'storage',
			name: 'Storage',
			price: '$6',
			unit: 'per TB per month',
			cta: { label: 'Choose Storage', href: '/x?plan=storage' }
		});
		expect(usage!.features).toEqual([
			'Minimum $1 a month',
			'Downloads up to 3× your stored data included',
			'Then $0.01 per extra GB downloaded',
			'API requests are never charged'
		]);
	});

	it('prices a capacity plan per block with its first term and Founders spots', () => {
		expect(capacity!).toMatchObject({
			price: '$54',
			unit: 'per month',
			cta: { label: 'Choose Founders', href: '/x?plan=founders' }
		});
		expect(capacity!.blurb).toBe('10 TB of reserved capacity.');
		expect(capacity!.features).toContain('$40.50 for the first term');
		expect(capacity!.features).toContain('30 TB of downloads included each month');
		expect(capacity!.features).toContain('1 Founders spot left');
	});

	it('shows sold-out capacity without offering signup or early access for the plan', () => {
		const soldOut = { ...list.plans[1]!, founders_spots_left: 0 };
		const [card] = planCards({ ...list, plans: [soldOut] }, () => {
			throw new Error('Sold-out plans must not request an action');
		});
		expect(card).toMatchObject({
			id: soldOut.id,
			price: '$54',
			availability: 'Founders spots sold out'
		});
		expect(card?.cta).toBeUndefined();
	});

	it('prices an annual and a two-year plan, with downloads still per month', () => {
		const base = list.plans[1]!;
		const [annual, twoYear] = planCards(
			{
				...list,
				extra_per_gb: 0.001,
				plans: [
					{ ...base, id: 'annual', interval: 'year', interval_count: 1 },
					{ ...base, id: 'two-year', interval: 'year', interval_count: 2 }
				]
			},
			() => ({ label: 'x', href: '/x' })
		);
		expect(annual).toMatchObject({ unit: 'per year' });
		expect(twoYear).toMatchObject({ unit: 'per 2 years' });
		for (const card of [annual!, twoYear!]) {
			expect(card.features).toContain('30 TB of downloads included each month');
			expect(card.features).toContain('Then $0.001 per extra GB downloaded');
			expect(card.features.join(' ')).not.toMatch(/each (?:year|2 years)/);
		}
	});
});

describe('usd', () => {
	it('keeps the catalogue precision', () => {
		expect(usd(6)).toBe('$6');
		expect(usd(40.5)).toBe('$40.50');
		expect(usd(0.01)).toBe('$0.01');
		expect(usd(0.001)).toBe('$0.001');
		expect(usd(0.0125)).toBe('$0.0125');
	});
});

describe('livePricingFaq', () => {
	it('answers the download question from the live price list', () => {
		const faq = livePricingFaq(list);
		const answer = faq.find((f) => f.q === 'Do downloads or API requests cost extra?')!.a;
		expect(answer).toBe(
			'API requests are never charged. Each month, usage-based plans include downloads up to 3× your stored data, and capacity plans include the download allowance shown on the plan. Extra downloads cost $0.01 per GB.'
		);
		expect(answer).not.toMatch(/will be published/);
		expect(faq).toHaveLength(FAQ_PRICING.length);
		expect(faq.filter((f, i) => f.a !== FAQ_PRICING[i]!.a)).toHaveLength(1);
	});
});
