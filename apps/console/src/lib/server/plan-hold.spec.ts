import { describe, expect, it } from 'vitest';
import { planHold } from './plan-hold.js';

describe('planHold', () => {
	it('waits for a payment that is still being confirmed and says what to do if the bank asks', () => {
		const hold = planHold({ capacity_status: 'awaiting_payment', status: 'incomplete' });
		expect(hold.title).toBe('Waiting for your payment');
		expect(hold.message).toContain('bank asked you');
	});

	it.each(['past_due', 'unpaid'])(
		'names an overdue payment (%s) and why uploads stop',
		(status) => {
			const hold = planHold({ capacity_status: 'paused', status });
			expect(hold.title).toBe('Your payment is overdue');
			expect(hold.message).toContain('Uploads are paused');
		}
	);

	it('says a paused plan is paused when the cause is not an overdue payment', () => {
		const hold = planHold({ capacity_status: 'paused', status: 'canceled' });
		expect(hold.title).toBe('Your storage capacity is paused');
		expect(hold.message).not.toContain('active again');
	});

	it('keeps the generic notice for any other state', () => {
		const hold = planHold({ capacity_status: 'paid', status: 'active' });
		expect(hold.title).toBe('Your plan is not active');
	});
});
