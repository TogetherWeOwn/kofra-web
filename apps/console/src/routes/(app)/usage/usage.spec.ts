import { Kofra } from '@kofra/api';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server.js';
import { DEMO_WORKSPACE, liveWorkspace } from '#lib/server/workspace.js';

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
