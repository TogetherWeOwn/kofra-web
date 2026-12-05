// Copy for the pricing page. The page template and its Markdown twin both read from here.
import type { FaqItem, NavItem, Plan } from '@kofra/ui';
import type { Block } from '#lib/blocks.js';
import { FAQ_PRICING, PRIMARY_CTA } from '#lib/content.js';
import { PLANNED_PAYG_PER_TB } from '#lib/pricing-config.js';
import type { PriceList, PublicPlan } from '#lib/server/plans.js';
import { SIGN_IN_URL, SIGNUP_OPEN } from '#lib/site.js';

export const PRICING = {
	heading: 'Pricing',
	description: 'Kofra pricing for month-end pay-as-you-go storage and prepaid capacity plans.',
	lead: 'Pay for the storage you use or reserve capacity with a prepaid plan.',
	plansHeading: 'Plans',
	prepaid: {
		heading: 'Prepaid capacity plans',
		terms: 'Choose a 1-year, 2-year or 3-year term and pay up front for a fixed amount of storage.',
		discount: 'A first-year discount may be offered on eligible plans.',
		availability: 'Prices for unlisted prepaid plans will be announced before purchase opens.'
	},
	/** Under the plan cards. Tax is worked out by Checkout, before anything is paid. */
	taxNote: 'Prices are in US dollars. Any sales tax or VAT is shown at checkout before you pay.',
	how: {
		heading: 'How pay-as-you-go billing works',
		plannedRate: `Planned pay-as-you-go rate: $${PLANNED_PAYG_PER_TB.toFixed(2)} per TB per month (1 TB = 1,000 GB).`,
		lines: [
			'We record how much you store each day and bill the monthly average at the end of your billing month.',
			'There is no threshold billing. Reaching a usage or spending threshold does not trigger an early charge.',
			'There is no free tier. A paid plan or initial payment is required before uploading.',
			'API requests are never charged.'
		]
	},
	faqHeading: 'Pricing questions'
};

export const PAYG_START = {
	id: 'start-payg',
	heading: 'Start with pay-as-you-go'
};

export const PLAN_COMPARISON = {
	id: 'compare-plans',
	heading: 'Which storage plan fits?'
};

export const PLAN_COMPARISON_BLOCKS: Block[] = [
	{
		type: 'table',
		caption: 'Pay-as-you-go and prepaid capacity compared',
		head: ['What to compare', 'Pay-as-you-go', 'Prepaid capacity'],
		rows: [
			[
				'Best fit',
				'Storage needs that change or are hard to predict',
				'A predictable storage footprint'
			],
			['Storage', 'Billed on your monthly average', 'A fixed amount reserved for the term'],
			['Payment', 'Billed monthly. Check the plan for a minimum.', 'Paid up front for each term']
		]
	},
	{
		type: 'p',
		text: 'For prepaid capacity, allow for peak storage, including any data you plan to migrate. Check the monthly download allowance on the plan before choosing.'
	},
	{
		type: 'p',
		text: 'For pay-as-you-go, estimate your monthly bill with the [storage cost calculator](/calculator).'
	}
];

export const PAYG_START_BLOCKS: Block[] = [
	{
		type: 'p',
		text: SIGNUP_OPEN
			? `[${PRIMARY_CTA.label}](${PRIMARY_CTA.href}) and confirm your email. Already have a workspace? [Sign in](${SIGN_IN_URL}).`
			: `[${PRIMARY_CTA.label}](${PRIMARY_CTA.href}) if you’re new to Kofra. Already have a workspace? [Sign in](${SIGN_IN_URL}).`
	},
	{
		type: 'p',
		text: 'You can start once checkout is available in your workspace.'
	},
	{
		type: 'ol',
		items: [
			'Choose a pay-as-you-go plan during setup or under **Billing** in your workspace.',
			'Review the monthly minimum in Kofra and the total due today in Stripe Checkout before you pay.',
			'Return to Kofra and wait for payment confirmation before uploading.'
		]
	}
];

/** Whole dollars without cents; otherwise at least cents and as many digits as the catalogue has. */
export const usd = (amount: number) =>
	new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency: 'USD',
		minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
		maximumFractionDigits: 6
	}).format(amount);

const period = (p: PublicPlan) =>
	p.interval_count === 1 ? p.interval : `${p.interval_count} ${p.interval}s`;

/** Plan cards for the live price list. `cta` builds each plan's call to action. */
export function planCards(list: PriceList, cta: (plan: PublicPlan) => NavItem): Plan[] {
	return list.plans.map((p) => {
		const soldOut = p.founders_spots_left === 0;
		const features: string[] = [];
		if (p.minimum_monthly !== null) features.push(`Minimum ${usd(p.minimum_monthly)} a month`);
		if (p.first_term_amount !== null)
			features.push(`${usd(p.first_term_amount)} for the first term`);
		features.push(
			p.downloads_tb !== null
				? `${p.downloads_tb} TB of downloads included each month`
				: `Downloads up to ${list.download_multiple}× your stored data included`,
			`Then ${usd(list.extra_per_gb)} per extra GB downloaded`,
			'API requests are never charged'
		);
		if (p.founders_spots_left !== null && p.founders_spots_left > 0)
			features.push(
				`${p.founders_spots_left} Founders ${p.founders_spots_left === 1 ? 'spot' : 'spots'} left`
			);
		return {
			id: p.id,
			name: p.label,
			price: usd(p.amount),
			unit: p.capacity_tb === null ? `per TB per ${period(p)}` : `per ${period(p)}`,
			blurb:
				p.capacity_tb === null
					? 'Pay for what you store, billed on the monthly average.'
					: `${p.capacity_tb} TB of reserved capacity.`,
			...(soldOut ? { availability: 'Founders spots sold out' } : { cta: cta(p) }),
			features
		};
	});
}

const DOWNLOADS_Q = 'Do downloads or API requests cost extra?';

/** The pricing questions with the download answer taken from the live price list. */
export function livePricingFaq(list: PriceList, items: FaqItem[] = FAQ_PRICING): FaqItem[] {
	const capacity = list.plans.some((p) => p.downloads_tb !== null);
	const usage = list.plans.some((p) => p.downloads_tb === null);
	const allowances = [
		usage
			? `usage-based plans include downloads up to ${list.download_multiple}× your stored data`
			: '',
		capacity ? 'capacity plans include the download allowance shown on the plan' : ''
	]
		.filter(Boolean)
		.join(', and ');
	const a = `API requests are never charged. Each month, ${allowances}. Extra downloads cost ${usd(list.extra_per_gb)} per GB.`;
	return items.map((item) => (item.q === DOWNLOADS_Q ? { ...item, a } : item));
}
