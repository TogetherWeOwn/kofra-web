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
