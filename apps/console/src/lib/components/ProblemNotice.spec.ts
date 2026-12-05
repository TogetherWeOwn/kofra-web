import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import ProblemNotice from './ProblemNotice.svelte';

const page = vi.hoisted(() => ({
	data: { mode: 'live', ws: { features: { billing: true } } },
	route: { id: '/(app)/keys/new' }
}));
const resolve = vi.hoisted(() => vi.fn(() => '/billing'));

vi.mock('$app/state', () => ({ page }));
vi.mock('$app/paths', () => ({ resolve }));

test.each([
	['live', true, '/(app)/keys/new', 'account_read_only', true],
	['live', false, '/(app)/keys/new', 'account_read_only', false],
	['demo', true, '/(app)/keys/new', 'account_read_only', false],
	['live', true, '/(app)/billing', 'account_read_only', false],
	['live', true, '/(app)/keys/new', 'service_unavailable', false]
])('renders recovery for %s / billing %s / %s / %s', (mode, billing, route, code, showLink) => {
	page.data.mode = mode;
	page.data.ws.features.billing = billing;
	page.route.id = route;
	resolve.mockClear();

	const { body } = render(ProblemNotice, {
		props: {
			problem: {
				code,
				message: 'The request was refused.',
				hint: 'Contact support if it continues.',
				requestId: 'ref-test-123'
			}
		}
	});

	expect(body).toContain('role="alert"');
	expect(body).toContain('The request was refused.');
	expect(body).toContain('ref-test-123');
	if (showLink) {
		expect(resolve).toHaveBeenCalledWith('/(app)/billing');
		expect(body).toContain('<a href="/billing">Billing</a>');
		expect(body).toContain('check your plan and payment status');
	} else {
		expect(resolve).not.toHaveBeenCalled();
		expect(body).not.toContain('href="/billing"');
		expect(body).toContain('Contact support if it continues.');
	}
});
