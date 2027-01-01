import { Kofra, type UsageDay } from '@kofra/api';
import { DemoApi, emptyState } from '@kofra/api/demo';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import { load } from './+page.server.js';
import Page from './+page.svelte';
import { GET } from './export.csv/+server.js';
import type { PageData } from './$types';
import { DEMO_WORKSPACE } from '#lib/server/workspace.js';

vi.mock('$app/paths', () => ({ resolve: (route: string) => route.replace('/(app)', '') }));

const row = (
	day: string,
	stored: number,
	uploaded: number,
	flags: Partial<UsageDay> = {}
): UsageDay => ({
	day,
	status: 'final',
	peak_stored_bytes: stored,
	uploaded_bytes: uploaded,
	downloaded_bytes: 2048,
	requests_approx: 100,
	...flags
});
const mixed = [
	row('2026-11-15', 4096, 512, { peak_stored_bytes_measured: true }),
	row('2026-11-16', 0, 0),
	row('2026-11-17', 0, 0, { peak_stored_bytes_measured: true, uploaded_bytes_measured: false }),
	row('2026-11-18', 8192, 256, {
		peak_stored_bytes_measured: true,
		uploaded_bytes_measured: true
	}),
	row('2026-11-19', 0, 0, { peak_stored_bytes_measured: false, uploaded_bytes_measured: true }),
	row('2026-11-20', 0, 0, { peak_stored_bytes_measured: false, uploaded_bytes_measured: false })
];

function usageEvent(days: UsageDay[], downloads: Partial<PageData['usage']['downloads']> = {}) {
	const asOf = '2026-11-20T12:00:00Z';
	const usage: PageData['usage'] = {
		as_of: asOf,
		stored_bytes: 4096,
		storage_limit_bytes: null,
		object_count: 1,
		over_limit: null,
		upload_24h: { used_bytes: 0, limit_bytes: null, remaining_bytes: null, resets_at: asOf },
		downloads: {
			used_bytes: 0,
			allowance_bytes: null,
			period_start: asOf,
			over_bytes: 0,
			...downloads
		},
		open_uploads: { count: 0, limit: 1 }
	};
	const answers: Record<string, unknown> = {
		'/v1/usage': usage,
		'/v1/usage/buckets': { data: [], next_cursor: null },
		'/v1/usage/days': { data: days, next_cursor: null },
		'/v1/buckets': { data: [], next_cursor: null }
	};
	const fetch = async (input: RequestInfo | URL) =>
		Response.json(answers[new URL(String(input)).pathname]);
	const api = new Kofra({ token: 'example', fetch, maxRetries: 0 });
	return { locals: { api, workspace: DEMO_WORKSPACE, countsComplete: async () => true } };
}

async function chart(
	days: UsageDay[],
	label: string,
	downloads?: Partial<PageData['usage']['downloads']>
) {
	const loaded = await load(usageEvent(days, downloads) as unknown as Parameters<typeof load>[0]);
	const data = { ws: DEMO_WORKSPACE, ...loaded } as PageData;
	const { body } = render(Page, { props: { data } });
	const html = body.split(`aria-label="${label}"`)[1]!.split('</section>')[0]!;
	const rows = [...html.split('<tbody>')[1]!.matchAll(/<tr.*?<\/tr>/gs)].map(([tr]) =>
		[...tr.matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/gs)].map(([, cell]) =>
			cell!
				.split(/<[^>]*>/)
				.join('')
				.trim()
		)
	);
	const line = /<path d="([^"]*)" class="line/.exec(html)?.[1];
	const area = /<path d="([^"]*)" class="area/.exec(html)?.[1];
	return { body, html, rows, line, area };
}

/** The left and right edge of each closed shape in a path of absolute M, H and V commands. */
const spans = (path: string) =>
	path
		.split('Z')
		.filter((shape) => shape.trim())
		.map((shape) => {
			const xs = [...shape.matchAll(/[MH](-?[\d.]+)/g)].map(([, x]) => Number(x));
			return [Math.min(...xs), Math.max(...xs)];
		});

describe('Daily measurement state', () => {
	it('charts a measured zero and leaves a gap for unmeasured and unknown days', async () => {
		const { html, rows, line } = await chart(mixed, 'Stored per day');
		expect(rows).toEqual([
			['15 Nov', '4.1 KB', 'Final'],
			['16 Nov', 'Unknown', 'Final'],
			['17 Nov', '0 B', 'Final'],
			['18 Nov', '8.19 KB', 'Final'],
			['19 Nov', 'Not measured', 'Final'],
			['20 Nov', 'Not measured', 'Final']
		]);
		expect(line!.match(/M/g)).toHaveLength(2);
		expect(html).toContain('aria-valuetext="20 Nov: Not measured"');
		expect(html).toContain('A gap means the amount was not measured or is unknown.');
	});

	it('reads Unknown for every day without a flag, whatever its amount', async () => {
		const { html, rows, line, area } = await chart(
			[
				row('2026-11-15', 4096, 512),
				row('2026-11-16', 0, 0),
				row('2026-11-17', 8192, 0, { uploaded_bytes_measured: true })
			],
			'Stored per day'
		);
		expect(rows.map(([, amount]) => amount)).toEqual(['Unknown', 'Unknown', 'Unknown']);
		expect({ line, area }).toEqual({ line: '', area: '' });
		expect(html).toContain('aria-valuetext="17 Nov: Unknown"');
	});

	it('shows an amount for every day of the demo', async () => {
		const { rows, line } = await chart(new DemoApi(emptyState()).usageDays(), 'Stored per day');
		expect(rows).toHaveLength(30);
		for (const [, amount] of rows) expect(amount).toMatch(/^[\d.]+ [KMGT]?B$/);
		expect(line!.match(/M/g)).toHaveLength(1);
	});

	it('fills only the days with an amount, never across a gap', async () => {
		const { line, area } = await chart(mixed, 'Stored per day');
		const drawn = line!
			.split('M')
			.filter(Boolean)
			.map((part) => spans(`M${part}`)[0]);
		expect(drawn).toHaveLength(2);
		expect(spans(area!)).toEqual(drawn);
		expect(drawn[0]![1]).toBeLessThan(drawn[1]![0]!);
	});

	it('draws one unbroken line when every day has an amount', async () => {
		const { html, line } = await chart([mixed[0]!, mixed[2]!, mixed[3]!], 'Stored per day');
		expect(line!.match(/M/g)).toHaveLength(1);
		expect(html).not.toContain('A gap means');
	});

	it('keeps every day, download and request on the page', async () => {
		const { body, rows } = await chart(mixed, 'Downloads per day');
		expect(rows).toEqual(
			['15 Nov', '16 Nov', '17 Nov', '18 Nov', '19 Nov', '20 Nov'].map((d) => [
				d,
				'2.05 KB',
				'Final'
			])
		);
		expect(body).toContain('Requests, last 6 days');
		expect(body).toContain('>600</p>');
	});

	it('splits Downloads per day by period_start only when downloads.measured is true', async () => {
		const periodStart = '2026-11-18T00:00:00Z';
		const expectedRows = ['15 Nov', '16 Nov', '17 Nov', '18 Nov', '19 Nov', '20 Nov'].map((d) => [
			d,
			'2.05 KB',
			'Final'
		]);
		const cases = [
			{ downloads: { period_start: periodStart, measured: true }, split: true },
			{ downloads: { period_start: periodStart, measured: false }, split: false },
			{ downloads: { period_start: periodStart }, split: false }
		];
		for (const { downloads, split } of cases) {
			const label = `measured=${String(downloads.measured)}`;
			const { html, rows } = await chart(mixed, 'Downloads per day', downloads);
			expect.soft(rows, label).toEqual(expectedRows);
			const bars = [...html.matchAll(/<path\b[^>]*class="col (cur|ctx)\b/g)].map(([, cls]) => cls);
			expect
				.soft(bars, label)
				.toEqual(
					split
						? ['ctx', 'ctx', 'ctx', 'cur', 'cur', 'cur']
						: ['cur', 'cur', 'cur', 'cur', 'cur', 'cur']
				);
			expect.soft(html.includes('class="legend'), label).toBe(split);
			expect.soft(html.includes('This month'), label).toBe(split);
			expect.soft(html.includes('Earlier'), label).toBe(split);
		}
	});

	it('exports each flag on its own beside the unchanged dates and counts', async () => {
		const res = await GET(usageEvent(mixed) as unknown as Parameters<typeof GET>[0]);
		expect((await res.text()).split('\r\n')).toEqual([
			'day,status,peak_stored_bytes,uploaded_bytes,downloaded_bytes,requests_approx,peak_stored_bytes_measured,uploaded_bytes_measured',
			'2026-11-15,final,4096,512,2048,100,true,',
			'2026-11-16,final,0,0,2048,100,,',
			'2026-11-17,final,0,0,2048,100,true,false',
			'2026-11-18,final,8192,256,2048,100,true,true',
			'2026-11-19,final,0,0,2048,100,false,true',
			'2026-11-20,final,0,0,2048,100,false,false',
			''
		]);
	});
});
