// Copy for the pricing page. The page template and its Markdown twin both read from here.
import type { FaqItem, NavItem, Plan } from '@kofra/ui';
import { FAQ_PRICING } from '#lib/content.js';
import type { PriceList, PublicPlan } from '#lib/server/plans.js';

export const PRICING = {
	heading: 'Pricing',
	description:
		'Kofra pricing for usage-based storage and planned fixed-term backup vaults paid up front.',
	lead: 'Pay for the storage you use or reserve capacity with a fixed-term backup vault. Plan prices will be announced before purchasing opens.',
	/** The lead once the live price list is shown. */
	liveLead: 'Pay for the storage you use or reserve capacity with a fixed-term backup vault.',
	plansHeading: 'Plans',
	/** Under the plan cards. Tax is worked out by Checkout, before anything is paid. */
	taxNote: 'Prices are in US dollars. Any sales tax or VAT is shown at checkout before you pay.',
	how: {
		heading: 'How pay-as-you-go billing works',
		lines: [
			'We record how much you store each day and bill the monthly average.',
			'A paid plan or initial payment is required before uploading.',
			'API requests are never charged.',
			'Storage and Team are billed monthly. You can cancel any time.'
		]
	},
	faqHeading: 'Pricing questions'
};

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
		if (p.founders_spots_left !== null)
			features.push(
				p.founders_spots_left === 0
					? 'Founders spots sold out'
					: `${p.founders_spots_left} Founders ${p.founders_spots_left === 1 ? 'spot' : 'spots'} left`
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
			cta: cta(p),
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
