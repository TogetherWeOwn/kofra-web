import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import type { PageProps } from './$types';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({ resolve: () => '/tokens' }));

test('a native roll failure keeps the confirmation form and problem details', () => {
	const props = {
		data: { rolling: true, name: null, csrf: 'test-csrf' },
		form: {
			problem: {
				message: 'Too many requests.',
				hint: 'Wait a moment, then try again.',
				requestId: 'req_test'
			}
		}
	} as PageProps;

	const { body } = render(Page, { props });

	expect(body).toContain('method="POST"');
	expect(body).toMatch(/<button type="submit"[^>]*>(?:<!---->)?Roll token(?:<!---->)?<\/button>/);
	expect(body).toContain('>Cancel</a>');
	expect(body).toContain('Too many requests.');
	expect(body).toContain('Wait a moment, then try again.');
	expect(body).toContain('req_test');
});

test('a refused token form keeps entered fields and allowed addresses in SSR', () => {
	const props = {
		data: {
			rolling: false,
			name: null,
			csrf: 'test-csrf',
			scopeGroups: [{ label: 'Buckets', scopes: { 'buckets:read': 'View buckets' } }]
		},
		form: {
			input: {
				name: 'Early token',
				scopes: ['buckets:read'],
				buckets: 'photos',
				addresses: '192.0.2.1\n198.51.100.2',
				expiry: '365'
			},
			field: 'scopes',
			problem: { message: 'Choose at least one listed scope.' }
		}
	} as unknown as PageProps;

	const { body } = render(Page, { props });

	expect(body).toContain('value="Early token"');
	expect(body).toContain('value="photos"');
	expect(body).toMatch(/<textarea[^>]*>192\.0\.2\.1\n198\.51\.100\.2<\/textarea>/);
	expect(body).toMatch(/<option[^>]*value="365"[^>]*selected/);
	expect(body).toMatch(/<input[^>]*value="buckets:read"[^>]*checked/);
});
