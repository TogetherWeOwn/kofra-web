import { Kofra } from '@kofra/api';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server.js';
import Page from './+page.svelte';
import type { PageData } from './$types';
import { DEMO_WORKSPACE, liveWorkspace } from '#lib/server/workspace.js';

vi.mock('$app/paths', () => ({ resolve: (route: string) => route.replace('/(app)', '') }));

function usagePage(traffic: boolean, dailyStatus: number, totalsStatus = 200) {
	const totals = { stored_bytes: 4096, object_count: 2, storage_limit_bytes: null };
	const buckets = [{ bucket: 'example-bucket', stored_bytes: 4096, object_count: 2 }];
	const unavailable = (status: number) =>
		Response.json({ status, code: 'service_unavailable', detail: 'Try again.' }, { status });
	const fetch = vi.fn(async (input: RequestInfo | URL) => {
		const path = new URL(String(input)).pathname;
		switch (path) {
			case '/v1/usage':
				return totalsStatus === 200 ? Response.json(totals) : unavailable(totalsStatus);
			case '/v1/usage/buckets':
				return Response.json({ data: buckets, next_cursor: null });
			case '/v1/usage/days':
				return dailyStatus === 200
					? Response.json({ data: [], next_cursor: null })
					: unavailable(dailyStatus);
			default:
				throw new Error(`Unexpected request: ${path}`);
		}
	});
	const workspace = traffic ? DEMO_WORKSPACE : liveWorkspace('Example workspace');
	const api = new Kofra({ token: 'example', fetch, maxRetries: 0 });
	const event = { locals: { api, workspace, countsComplete: async () => true } };
	return { event: event as Parameters<typeof load>[0], totals, buckets, fetch };
}

describe('Usage page', () => {
	it('shows live totals and buckets without asking for unsupported daily history', async () => {
		const { event, totals, buckets, fetch } = usagePage(false, 503);
		await expect(load(event)).resolves.toMatchObject({
			usage: totals,
			buckets,
			days: null,
			notice: 'Downloads and daily history are pending.'
		});
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('keeps totals and buckets when an enabled daily history read returns 503', async () => {
		const { event, totals, buckets } = usagePage(true, 503);
		await expect(load(event)).resolves.toMatchObject({ usage: totals, buckets, days: null });
	});

	it('distinguishes an empty daily history from an unavailable one', async () => {
		await expect(load(usagePage(true, 200).event)).resolves.toMatchObject({ days: [] });
	});

	it('preserves the error status when current usage is unavailable', async () => {
		await expect(load(usagePage(false, 503, 503).event)).rejects.toMatchObject({ status: 503 });
	});
});

describe('Billing link on Usage', () => {
	const owner = liveWorkspace('Example workspace', 'owner', true);
	const member = liveWorkspace('Example workspace');

	it.each([
		{ scenario: 'at the limit', ws: owner, used: 4096, limit: 4096, visible: true },
		{ scenario: 'above the limit', ws: owner, used: 4097, limit: 4096, visible: true },
		{ scenario: 'with zero capacity', ws: owner, used: 0, limit: 0, visible: true },
		{ scenario: 'below the limit', ws: owner, used: 4095, limit: 4096, visible: false },
		{ scenario: 'with an unknown limit', ws: owner, used: 4096, limit: null, visible: false },
		{ scenario: 'without billing', ws: member, used: 4096, limit: 4096, visible: false },
		{ scenario: 'in the demo', ws: DEMO_WORKSPACE, used: 4096, limit: 4096, visible: false }
	])('renders the expected Billing link $scenario', ({ ws, used, limit, visible }) => {
		const asOf = '2026-01-01T00:00:00Z';
		const data: PageData = {
			account: null,
			workspace: ws.name,
			ws,
			workspaceReady: true,
			canResumeSetup: false,
			mode: ws.kind === 'live' ? 'live' : 'demo',
			csrf: undefined,
			countsComplete: true,
			countsCapped: false,
			buckets: [],
			days: null,
			notice: 'Daily history is temporarily unavailable.',
			open: null,
			crumbs: [{ label: 'Usage' }],
			usage: {
				as_of: asOf,
				stored_bytes: used,
				storage_limit_bytes: limit,
				object_count: 1,
				over_limit: null,
				upload_24h: { used_bytes: 0, limit_bytes: null, remaining_bytes: null, resets_at: asOf },
				downloads: { used_bytes: 0, allowance_bytes: null, period_start: asOf, over_bytes: 0 },
				open_uploads: { count: 0, limit: 1 }
			}
		};
		const { body } = render(Page, { props: { data } });
		expect(body.includes('Storage limit reached')).toBe(visible);
		expect(body.includes('href="/billing">Billing</a>')).toBe(visible);
	});
});
