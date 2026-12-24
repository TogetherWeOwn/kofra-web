import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { liveWorkspace } from '#lib/server/workspace.js';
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
		ws: { kind: 'live', features: { traffic: false, events: false, createBuckets: true } },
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

describe('Recent activity on the overview', () => {
	const ws = { kind: 'live', features: { traffic: false, events: true } };
	const event = {
		id: 'evt_1',
		type: 'bucket.created',
		created_at: '2026-12-05T09:00:00Z',
		data: { bucket: 'photos' }
	};

	it.each([
		['the newest events', [event], 'Bucket photos created'],
		['that nothing has happened in a quiet workspace', [], 'Nothing has happened'],
		['that it cannot tell which events are the latest', null, 'too much activity']
	])('shows %s', (_, recent, shown) => {
		const html = overview({ ws, recent });
		expect(html).toContain(shown);
		expect(html.includes('<time')).toBe(recent !== null && recent.length > 0);
	});
});

it.each([0, 1])('offers no bucket creation to a viewer (%i buckets)', (bucketCount) => {
	const { features } = liveWorkspace('Example workspace', 'viewer');
	const html = overview({ bucketCount, ws: { kind: 'live', features } });
	expect(html).not.toMatch(/create (bucket|your first bucket)/i);
});
