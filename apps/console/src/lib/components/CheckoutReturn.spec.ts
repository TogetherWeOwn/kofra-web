import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import CheckoutReturn from './CheckoutReturn.svelte';

const page = vi.hoisted(() => ({ data: { canResumeSetup: false } }));
vi.mock('$app/state', () => ({ page }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));

test('links a confirmed Billing return directly to upload setup', () => {
	page.data.canResumeSetup = true;
	const { body } = render(CheckoutReturn, { props: { status: 'paid', route: '/(app)/billing' } });

	expect(body).toContain('Paid storage is available.');
	expect(body).toContain('<a href="/start">Continue to upload setup</a>');
});

test('keeps the payment check while payment is pending', () => {
	page.data.canResumeSetup = true;
	const { body } = render(CheckoutReturn, {
		props: { status: 'pending', route: '/(app)/billing' }
	});

	expect(body).toContain('Confirming your payment.');
	expect(body).toContain('Check payment status again');
	expect(body).not.toContain('Continue to upload setup');
});

test.each(['/(app)/billing', '/(app)/start'] as const)(
	'offers a fresh payment check in setup when status is unavailable on %s',
	(route) => {
		page.data.canResumeSetup = true;
		const { body } = render(CheckoutReturn, { props: { status: 'unavailable', route } });

		expect(body).toContain('Billing status is unavailable.');
		expect(body).toContain('<a href="/start">Check payment and continue setup</a>');
	}
);

test('omits the recovery link when setup is unavailable', () => {
	page.data.canResumeSetup = false;
	const { body } = render(CheckoutReturn, {
		props: { status: 'unavailable', route: '/(app)/billing' }
	});

	expect(body).toContain('Check payment status again');
	expect(body).not.toContain('Check payment and continue setup');
});

test.each([
	{ route: '/(app)/billing', canResumeSetup: false },
	{ route: '/(app)/start', canResumeSetup: true }
] as const)('omits the setup link on $route with canResumeSetup=$canResumeSetup', (scenario) => {
	page.data.canResumeSetup = scenario.canResumeSetup;
	const { body } = render(CheckoutReturn, { props: { status: 'paid', route: scenario.route } });

	expect(body).toContain('Paid storage is available.');
	expect(body).not.toContain('Continue to upload setup');
});
