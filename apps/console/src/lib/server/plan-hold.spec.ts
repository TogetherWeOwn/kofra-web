import { describe, expect, it } from 'vitest';
import { planHold } from './plan-hold.js';

describe('planHold', () => {
	it('waits for a payment that is still being confirmed, and reloads', () => {
		const hold = planHold({ capacity_status: 'awaiting_payment', status: 'incomplete' });
		expect(hold).toMatchObject({ title: 'Waiting for your payment', pending: true });
	});

	it.each(['past_due', 'unpaid'])(
		'names an overdue payment (%s) and why uploads stop',
		(status) => {
			const hold = planHold({ capacity_status: 'paused', status });
			expect(hold.title).toBe('Your payment is overdue');
			expect(hold.message).toContain('Uploads are paused');
			expect(hold.pending).toBe(false);
		}
	);

	it('says a paused plan is paused when the cause is not an overdue payment', () => {
		const hold = planHold({ capacity_status: 'paused', status: 'canceled' });
		expect(hold.title).toBe('Your storage capacity is paused');
		expect(hold.pending).toBe(false);
	});
});
