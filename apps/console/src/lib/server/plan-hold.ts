import type { BillingState } from './billing.js';

// What Get started tells a customer whose plan exists but cannot take uploads yet. Server-side
// text keeps it out of the client bundle.
export interface PlanHold {
	title: string;
	message: string;
	// The Billing link says what the customer can do there.
	action: string;
	// A payment Stripe is still confirming: the page reloads itself.
	pending: boolean;
}

export function planHold({
	capacity_status,
	status
}: Pick<BillingState, 'capacity_status' | 'status'>): PlanHold {
	if (capacity_status === 'awaiting_payment')
		return {
			title: 'Waiting for your payment',
			message:
				'Storage access starts after your payment is confirmed. This page continues on its own.',
			action: 'Open Billing',
			pending: true
		};
	if (capacity_status === 'paused' && (status === 'past_due' || status === 'unpaid'))
		return {
			title: 'Your payment is overdue',
			message: 'Uploads are paused until the payment is settled.',
			action: 'Open Billing to review the payment',
			pending: false
		};
	if (capacity_status === 'paused')
		return {
			title: 'Your storage capacity is paused',
			message: 'Uploads wait until it is active again.',
			action: 'Open Billing to see why',
			pending: false
		};
	return {
		title: 'Your plan is not active',
		message: 'Billing shows its status.',
		action: 'Open Billing',
		pending: false
	};
}
