import type { BillingState } from './billing.js';

export interface PlanHold {
	title: string;
	message: string;
	action: string;
	/** The action opens the Stripe payment portal instead of Billing. */
	portal?: boolean;
}

export function planHold({
	capacity_status,
	card_missing,
	portal,
	status
}: Pick<BillingState, 'capacity_status' | 'card_missing' | 'status'> &
	Partial<Pick<BillingState, 'portal'>>): PlanHold {
	if (card_missing)
		return {
			title: 'Add a card to your plan',
			message: 'Paid storage is paused because your subscription has no card.',
			action: portal ? 'Add a card in Stripe' : 'Open Billing',
			portal
		};
	if (capacity_status === 'awaiting_payment')
		return {
			title: 'Waiting for your payment',
			message:
				'Storage access starts after your payment is confirmed. If your bank asked you to confirm it, finish that step and reload this page.',
			action: 'Open Billing'
		};
	if (capacity_status === 'paused' && (status === 'past_due' || status === 'unpaid'))
		return {
			title: 'Your payment is overdue',
			message: 'Uploads are paused until the payment is settled.',
			action: 'Open Billing to review the payment'
		};
	if (capacity_status === 'paused')
		return {
			title: 'Your storage capacity is paused',
			message: 'Billing shows what to do next.',
			action: 'Open Billing to see why'
		};
	return {
		title: 'Your plan is not active',
		message: 'Billing shows its status.',
		action: 'Open Billing'
	};
}
