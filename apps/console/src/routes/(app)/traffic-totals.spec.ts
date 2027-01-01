import { DemoApi, emptyState } from '@kofra/api/demo';
import { render } from 'svelte/server';
import { describe, expect, it, vi } from 'vitest';
import Overview from './+page.svelte';
import Usage from './usage/+page.svelte';
import { DEMO_WORKSPACE } from '#lib/server/workspace.js';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'example-csrf' } } }));

const demo = new DemoApi(emptyState());
const data = {
	ws: DEMO_WORKSPACE,
	workspace: DEMO_WORKSPACE.name,
	mode: 'demo' as const,
	account: demo.account(),
	workspaceReady: true,
	canResumeSetup: false,
	csrf: undefined,
	countsComplete: true,
	countsCapped: false,
	crumbs: [],
	settingUp: false as const,
	bucketCount: 1,
	moreBuckets: false,
	keyCount: 0,
	moreKeys: false,
	recent: [],
	largest: [],
	buckets: [],
	days: null,
	notice: '',
	open: null
};

const uploads = 'Uploads, last 24 hours';
const downloads = 'Downloads this month';
const reset = '6 Dec 2026, 00:00 UTC';

function tile(body: string, label: string) {
	const html = body.match(/<li\b[^>]*>.*?<\/li>/gs)!.find((item) => item.includes(label))!;
	const text = html
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return { html, text };
}

describe.each([
	{ name: 'Overview', Page: Overview, storage: 'Stored', detail: `100 B left until ${reset}` },
	{ name: 'Usage', Page: Usage, storage: 'Stored now', detail: `Resets ${reset}` }
])('Traffic totals on $name', ({ Page, storage, detail }) => {
	function totals(upload: { measured?: boolean }, download: { measured?: boolean }) {
		const asOf = '2026-12-05T10:00:00Z';
		const usage = {
			...demo.usage(),
			as_of: asOf,
			stored_bytes: 50,
			storage_limit_bytes: 100,
			upload_24h: {
				...upload,
				used_bytes: 0,
				limit_bytes: 100,
				remaining_bytes: 100,
				resets_at: '2026-12-06T00:00:00Z'
			},
			downloads: {
				...download,
				used_bytes: 0,
				allowance_bytes: 200,
				period_start: asOf,
				over_bytes: 0
			}
		};
		const props = { data: { ...data, usage }, form: null };
		return render(Page, { props }).body;
	}

	it.each([
		{ upload: { measured: false }, download: {}, up: 'Not measured', down: 'Unknown' },
		{ upload: {}, download: { measured: false }, up: 'Unknown', down: 'Not measured' }
	])('shows only $up for uploads and $down for downloads', ({ upload, download, up, down }) => {
		const body = totals(upload, download);
		for (const [label, status] of [
			[uploads, up],
			[downloads, down]
		] as const) {
			const { text, html } = tile(body, label);
			expect.soft(text).toBe(`${label} ${status}`);
			expect.soft(html).not.toMatch(/<meter\b|role="meter"|aria-value|aria-label/);
		}
		const stored = tile(body, storage);
		expect(stored.text).toBe(`${storage} 50 B 50% of 100 B`);
		expect(stored.html).toContain('role="meter"');
	});

	it('shows measured zeros with meters and details', () => {
		const body = totals({ measured: true }, { measured: true });
		const up = tile(body, uploads);
		const down = tile(body, downloads);
		expect(up.text).toBe(`${uploads} 0 B ${detail}`);
		expect(down.text).toBe(`${downloads} 0 B 0% of 200 B included`);
		for (const { html } of [up, down]) {
			expect(html).toContain('role="meter"');
			expect(html).toContain('aria-valuenow="0"');
			expect(html).toContain('aria-valuetext="0 B used, 0%');
		}
	});
});
