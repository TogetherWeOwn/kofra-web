import type { BillingState } from './billing.js';

export interface PlanHold {
	title: string;
	message: string;
	action: string;
}

export function planHold({
	capacity_status,
	status
}: Pick<BillingState, 'capacity_status' | 'status'>): PlanHold {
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
