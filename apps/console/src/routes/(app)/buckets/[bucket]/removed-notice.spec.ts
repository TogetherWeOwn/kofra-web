import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import Page from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: {} } }));

it.each([
	['only kept files', { deleted: 0, skipped: 2, unconfirmed: 0 }, 'info', 'No files deleted'],
	['a deleted file', { deleted: 1, skipped: 2, unconfirmed: 0 }, 'success', 'Files deleted'],
	['an unconfirmed file', { deleted: 1, skipped: 0, unconfirmed: 1 }, 'warning', 'Files deleted'],
	[
		'only unconfirmed files',
		{ deleted: 0, skipped: 0, unconfirmed: 2 },
		'warning',
		'Not confirmed'
	],
	['kept and unconfirmed', { deleted: 0, skipped: 1, unconfirmed: 1 }, 'warning', 'Not confirmed']
])('reports %s without a false success', (_, removed, tone, title) => {
	const data = {
		bucket: {
			name: 'photos',
			created_at: '2026-11-20T12:00:00Z',
			stored_bytes: 0,
			object_count: 0
		},
		prefix: '',
		listing: { folders: [], files: [], next: null },
		folders: [],
		removed
	};
	const { body } = render(Page, { props: { data } as unknown as PageProps });
	const notice = /<div class="notice (\w+)[^>]*>.*?<p class="title[^>]*>([^<]+)</s.exec(body);
	expect(notice?.slice(1)).toEqual([tone, title]);
	// Storage may have deleted a file it did not confirm.
	if (title === 'Not confirmed') expect(body).not.toMatch(/No files deleted|0 files deleted/);
});
