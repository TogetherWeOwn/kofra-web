import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import Overview from './+page.svelte';
import type { PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'example-csrf' } } }));

const usage = (objects: number) => ({
	as_of: '2026-12-05T10:00:00Z',
	stored_bytes: 0,
	storage_limit_bytes: 1_000_000_000,
	object_count: objects,
	upload_24h: {
		used_bytes: 0,
		limit_bytes: 1,
		remaining_bytes: 1,
		resets_at: '2026-12-06T00:00:00Z'
	},
	downloads: { used_bytes: 0, allowance_bytes: null }
});

function overview(extra: object = {}) {
	const data = {
		settingUp: false,
		usage: usage(0),
		countsComplete: true,
		largest: [],
		bucketCount: 0,
		moreBuckets: false,
		keyCount: 0,
		recent: [],
		canResumeSetup: true,
		ws: { kind: 'live', features: { traffic: false, events: false } },
		account: { s3_endpoint: 'https://storage.example.test' },
		...extra
	} as unknown as PageProps['data'];
	return render(Overview, { props: { data, form: null } }).body;
}

describe('Overview for a self-serve workspace that has not stored a file', () => {
	it('points to Get started before the generic bucket form', () => {
		const html = overview();
		expect(html).toContain('No files stored yet');
		expect(html).toContain('href="/start"');
		expect(html.indexOf('No files stored yet')).toBeLessThan(
			html.indexOf('Create your first bucket')
		);
	});

	it('still points to Get started when buckets or keys already exist', () => {
		const html = overview({ bucketCount: 1, keyCount: 1 });
		expect(html).toContain('href="/start"');
	});

	it.each([
		['the first file is stored', { usage: usage(3) }],
		['counts are still being recounted', { countsComplete: false }],
		['setup is not available to this member', { canResumeSetup: false }],
		['the workspace is still being set up', { settingUp: true }]
	])('does not point to Get started when %s', (_, extra) => {
		expect(overview(extra)).not.toContain('No files stored yet');
	});
});
