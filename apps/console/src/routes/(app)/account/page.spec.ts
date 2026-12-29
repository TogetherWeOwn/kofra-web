import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import type { PageProps } from './$types';
import Page from './+page.svelte';

const state = vi.hoisted(() => ({ url: new URL('https://console.example/account') }));
vi.mock('$app/state', () => ({ page: state, navigating: { to: null } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn()
}));
vi.mock('$app/forms', () => ({ enhance: () => ({ destroy() {} }) }));

const codes = Array.from({ length: 10 }, (_, i) => `code-${String(i + 1).padStart(2, '0')}`);

function accountData(user: Partial<PageProps['data']['user']> = {}) {
	return {
		user: {
			id: 'usr_1',
			name: 'Owner',
			email: 'owner@example.com',
			email_verified: true,
			totp: false,
			passkeys: 0,
			recovery_codes_left: 0,
			created_at: '2026-12-01T00:00:00Z',
			...user
		},
		passkeys: [],
		defaultPasskeyName: 'Passkey on browser',
		passwordOptional: false,
		removePasskey: null,
		sessions: [],
		security: [],
		disable: false,
		csrf: 'test-csrf',
		crumbs: [{ label: 'Account' }]
	} as unknown as PageProps['data'];
}

describe('Account recovery-code reveal without a reload', () => {
	it('shows authenticator status and recovery count from totpConfirm alone', () => {
		const { body } = render(Page, {
			props: {
				data: accountData(),
				form: { section: 'totpConfirm', codes } as PageProps['form']
			}
		});

		expect(body).toMatch(/<p>(?:<!---->)?On(?:<!---->)?<\/p>/);
		expect(body).toContain('code-01');
		expect(body).toMatch(/<p>(?:<!---->)?10 left(?:<!---->)?<\/p>/);
		expect(body).toContain('Create new codes');
	});

	it('shows replacement recovery codes and count from recovery alone', () => {
		const { body } = render(Page, {
			props: {
				data: accountData({ totp: true, recovery_codes_left: 4 }),
				form: { section: 'recovery', codes } as PageProps['form']
			}
		});

		expect(body).toContain('code-10');
		expect(body).toMatch(/<p>(?:<!---->)?10 left(?:<!---->)?<\/p>/);
	});

	it('hides the earlier password changed notice when a password change is refused', () => {
		const previous = state.url;
		state.url = new URL('https://console.example/account?password=changed');
		try {
			const { body } = render(Page, {
				props: {
					data: accountData({ totp: true, recovery_codes_left: 10 }),
					form: {
						section: 'password',
						field: 'current',
						problem: { message: 'That email and password do not match.' }
					} as PageProps['form']
				}
			});

			expect(body).toContain('That email and password do not match.');
			expect(body).not.toContain('Password changed.');
		} finally {
			state.url = previous;
		}
	});
});
