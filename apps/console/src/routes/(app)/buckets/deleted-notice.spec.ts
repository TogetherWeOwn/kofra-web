import { Kofra } from '@kofra/api';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { DEMO_WORKSPACE } from '#lib/server/workspace.js';
import { load } from './+page.server.js';
import Page from './+page.svelte';
import type { PageData, PageProps } from './$types';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: {} } }));

const bucket = (name: string) => ({
	name,
	created_at: '2026-11-20T12:00:00Z',
	stored_bytes: 0,
	object_count: 0
});

interface Workspace {
	next?: string;
	/** What reading the bucket on its own answers; without it, the read must not happen. */
	read?: number;
	others?: string[];
	protectedBuckets?: string[];
	countsCapped?: boolean;
}

async function bucketsPage(query: string, workspace: Workspace) {
	const { next = null, read, others = [], protectedBuckets = [], countsCapped } = workspace;
	const fetch = async (input: RequestInfo | URL) => {
		const { pathname } = new URL(String(input));
		if (pathname === '/v1/buckets')
			return Response.json({ data: [bucket('photos')], next_cursor: next });
		if (pathname !== '/v1/buckets/archive' || !read) throw new Error(`Unexpected ${pathname}`);
		return read === 200
			? Response.json(bucket('archive'))
			: Response.json(
					{ status: read, code: read === 404 ? 'bucket_not_found' : 'service_unavailable' },
					{ status: read }
				);
	};
	const loaded = await load({
		locals: {
			api: new Kofra({ token: 'example', fetch, maxRetries: 0 }),
			files: { otherBuckets: async () => others.map(bucket) },
			countsCapped: async () => countsCapped ?? false,
			workspace: { protectedBuckets }
		},
		url: new URL(`https://console.example/buckets?${query}`)
	} as unknown as Parameters<typeof load>[0]);
	const data = { ws: DEMO_WORKSPACE, ...loaded } as PageData;
	return render(Page, { props: { data, form: null } as unknown as PageProps }).body;
}

it.each<[string, string, Workspace]>([
	['protected', 'deleted=archive', { protectedBuckets: ['archive'] }],
	['listed as not open in the console', 'deleted=archive', { others: ['archive'] }],
	['on a later page', 'deleted=archive', { next: 'photos', read: 200 }],
	['on an earlier page', 'deleted=archive&cursor=b', {}],
	['not readable right now', 'deleted=archive', { next: 'photos', read: 503 }],
	['possibly left out by the count cap', 'deleted=archive', { countsCapped: true }]
])('does not call a bucket gone when it is %s', async (_, query, workspace) => {
	const body = await bucketsPage(query, workspace);
	expect(body).toContain('photos');
	expect(body).not.toContain('Bucket deleted');
});

it.each<[string, Workspace]>([
	['the whole list no longer has it', {}],
	['the list goes on, but the bucket is not found', { next: 'photos', read: 404 }]
])('confirms a delete when %s', async (_, workspace) => {
	const body = await bucketsPage('deleted=archive', workspace);
	expect(body).toContain('Bucket deleted');
	expect(body).toContain('The bucket archive is gone.');
});
