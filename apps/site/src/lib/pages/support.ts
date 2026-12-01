import type { Block } from '#lib/blocks.js';
import { operator, supportEmail } from '../../../../../packages/billing-policy/seller.js';

export const SUPPORT = {
	heading: 'Support',
	description: 'Contact Kofra support for help with your account, cloud storage, or billing.',
	lead: `${operator}.`
};

export const SUPPORT_BLOCKS: Block[] = [
	{
		type: 'p',
		text: `Email [${supportEmail}](mailto:${supportEmail}) for help with your account, storage, or billing.`
	}
];
