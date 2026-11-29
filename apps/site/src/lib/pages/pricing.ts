// Copy for the pricing page. The page template and its Markdown twin both read from here.
import { PRICE } from '#lib/pricing-config.js';
import { PRICES_FINAL, SIGNUP_OPEN } from '#lib/site.js';

export const PRICING = {
	heading: 'Pricing',
	description: `Kofra pricing for pay-as-you-go storage and planned monthly or annual backup vaults.${PRICES_FINAL ? '' : SIGNUP_OPEN ? ' Example prices.' : ' Example prices for early access.'}`,
	lead: 'Pay for the storage you use, or plan ahead with a fixed-capacity backup vault. All plans include API requests and a monthly download allowance.',
	how: {
		heading: 'How pay-as-you-go billing works',
		lines: [
			'We record how much you store each day and bill the monthly average.',
			`Downloads count against an allowance of ${PRICE.downloadMultiple}× your average storage.`,
			'API requests are never charged.',
			'Storage and Team are billed monthly. You can cancel any time.'
		]
	},
	faqHeading: 'Pricing questions'
};
