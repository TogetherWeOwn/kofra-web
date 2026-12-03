import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProofReport, parseProofReport, PROOF_URL, resetProofCache } from './proof.js';

// Test fixtures only: these figures are synthetic and never shown publicly.
const NOW = Date.parse('2026-12-03T12:00:00Z');
const at = (t: number) => () => t;
const kofra = {
	id: 'kofra',
	checks: 1000,
	failed_checks: 1,
	upload_p50_ms: 100,
	upload_p95_ms: 200,
	download_p50_ms: 10,
	download_p95_ms: 20
};
const mail = { id: 'riaklo-mail', stored_bytes: 1_500_000_000, objects: 42 };
const report = { generated_at: '2026-12-03T11:00:00Z', window_days: 30, systems: [mail, kofra] };
const nulls = {
	checks: null,
	failed_checks: null,
	upload_p50_ms: null,
	upload_p95_ms: null,
	download_p50_ms: null,
	download_p95_ms: null,
	stored_bytes: null,
	objects: null
};

const service = (body: unknown, init: ResponseInit = {}) => ({
	fetch: vi.fn(async (request: Request) => {
		expect(request.url).toBe(PROOF_URL);
		return new Response(typeof body === 'string' ? body : JSON.stringify(body), init);
	})
});

describe('parseProofReport', () => {
	it('accepts a well-formed report, in the site order, with missing figures as null', () => {
		expect(parseProofReport(report, NOW)).toEqual({
			generatedAt: '2026-12-03T11:00:00Z',
			windowDays: 30,
			systems: [
				{ ...nulls, ...kofra },
				{ ...nulls, ...mail }
			]
		});
	});

	it('leaves out systems it has no wording for and systems without figures', () => {
		const parsed = parseProofReport(
			{ ...report, systems: [kofra, { id: 'other-app', checks: 5 }, { id: 'riaklo-drive' }] },
			NOW
		);
		expect(parsed?.systems.map((s) => s.id)).toEqual(['kofra']);
	});

	it('shows nothing when no known system has figures', () => {
		expect(parseProofReport({ ...report, systems: [] }, NOW)).toBeNull();
		expect(
			parseProofReport({ ...report, systems: [{ id: 'other-app', checks: 5 }] }, NOW)
		).toBeNull();
	});

	it.each([
		['a missing timestamp', { generated_at: undefined }],
		['a timestamp with milliseconds', { generated_at: '2026-12-03T11:00:00.000Z' }],
		['an impossible date', { generated_at: '2026-02-30T11:00:00Z' }],
		['figures over 48 hours old', { generated_at: '2026-12-01T11:59:59Z' }],
		['a report from the future', { generated_at: '2026-12-03T12:06:00Z' }],
		['a zero window', { window_days: 0 }],
		['a fractional window', { window_days: 1.5 }],
		['systems that are not a list', { systems: {} }],
		['a duplicate system', { systems: [kofra, kofra] }],
		['a malformed id', { systems: [{ ...kofra, id: 'Kofra!' }] }],
		['more failed checks than checks', { systems: [{ ...kofra, failed_checks: 1001 }] }],
		['a fractional failed count', { systems: [{ ...kofra, failed_checks: 0.5 }] }],
		['failed checks without a sample size', { systems: [{ ...kofra, checks: null }] }],
		['zero checks', { systems: [{ ...kofra, checks: 0 }] }],
		['a negative latency', { systems: [{ ...kofra, upload_p50_ms: -1 }] }],
		['a latency as text', { systems: [{ ...kofra, download_p50_ms: '10' }] }],
		['a 95th percentile under the median', { systems: [{ ...kofra, upload_p95_ms: 50 }] }],
		['a fractional object count', { systems: [{ ...mail, objects: 1.5 }] }],
		['an unsafe byte count', { systems: [{ ...mail, stored_bytes: 2 ** 60 }] }],
		['one malformed system among good ones', { systems: [kofra, { ...mail, objects: -1 }] }]
	])('rejects %s', (_, change) => {
		expect(parseProofReport({ ...report, ...change }, NOW)).toBeNull();
	});

	it('rejects anything that is not an object', () => {
		for (const v of [null, 'report', 1, []]) expect(parseProofReport(v, NOW)).toBeNull();
	});
});

describe('loadProofReport', () => {
	beforeEach(() => resetProofCache());

	it('shows nothing without the binding (switched off)', async () => {
		expect(await loadProofReport(undefined, at(NOW))).toBeNull();
	});

	it('reads the report through the binding and reuses it for five minutes', async () => {
		const api = service(report);
		expect((await loadProofReport(api, at(NOW)))?.systems).toHaveLength(2);
		expect(await loadProofReport(api, at(NOW + 4 * 60_000))).not.toBeNull();
		expect(api.fetch).toHaveBeenCalledTimes(1);
	});

	it('shows nothing for an error, a malformed body or an oversized body', async () => {
		expect(await loadProofReport(service('oops', { status: 500 }), at(NOW))).toBeNull();
		expect(await loadProofReport(service('{not json'), at(NOW))).toBeNull();
		expect(await loadProofReport(service('x'.repeat(17 * 1024)), at(NOW))).toBeNull();
	});

	it('shows nothing when the API does not answer', async () => {
		const api = { fetch: vi.fn(async () => Promise.reject(new Error('timeout'))) };
		expect(await loadProofReport(api, at(NOW))).toBeNull();
	});

	it.each([
		['an error', () => service('oops', { status: 503 })],
		['a malformed body', () => service('{not json')],
		['a report with no systems', () => service({ ...report, systems: [] })],
		['no answer', () => ({ fetch: vi.fn(async () => Promise.reject(new Error('timeout'))) })]
	])(
		'shows nothing once a refresh fails with %s, even with a good report before',
		async (_, api) => {
			await loadProofReport(service(report), at(NOW));
			expect(await loadProofReport(api(), at(NOW + 6 * 60_000))).toBeNull();
			expect(
				await loadProofReport(service('oops', { status: 503 }), at(NOW + 7 * 60_000))
			).toBeNull();
		}
	);

	it('never reuses a report whose figures have passed 48 hours', async () => {
		await loadProofReport(service({ ...report, generated_at: '2026-12-01T12:01:00Z' }), at(NOW));
		const failing = service('oops', { status: 503 });
		expect(await loadProofReport(failing, at(NOW + 2 * 60_000))).toBeNull();
		expect(failing.fetch).toHaveBeenCalledTimes(1);
	});

	it('shows nothing when the figures turn 48 hours old while a refresh is running', async () => {
		let t = NOW;
		const api = {
			fetch: vi.fn(async () => {
				t = NOW + 2_000;
				return new Response(JSON.stringify({ ...report, generated_at: '2026-12-01T12:00:01Z' }));
			})
		};
		expect(await loadProofReport(api, () => t)).toBeNull();
	});

	it.each([
		['a count rounded to zero by JSON', '"failed_checks": 1e-324'],
		['a fractional count JSON rounds to whole', '"checks": 9007199254740990.9'],
		['a count in exponent form', '"checks": 1e3'],
		['a count written as a decimal', '"checks": 1000.0']
	])('shows nothing for %s, sent as raw JSON', async (_, field) => {
		const raw = JSON.stringify({ ...report, systems: [{ id: 'kofra', checks: 1000 }] }).replace(
			'"checks":1000',
			field.startsWith('"checks"') ? field : `"checks": 1000, ${field}`
		);
		expect(await loadProofReport(service(raw), at(NOW))).toBeNull();
	});

	it('accepts plain whole-number counts sent as raw JSON', async () => {
		const raw =
			'{"generated_at":"2026-12-03T11:00:00Z","window_days":30,"systems":[{"id":"kofra","checks":1000,"failed_checks":0}]}';
		expect((await loadProofReport(service(raw), at(NOW)))?.systems[0]).toMatchObject({
			checks: 1000,
			failed_checks: 0
		});
	});

	it('forgets every copy when the API withdraws the figures (404)', async () => {
		await loadProofReport(service(report), at(NOW));
		expect(await loadProofReport(service('', { status: 404 }), at(NOW + 6 * 60_000))).toBeNull();
		expect(
			await loadProofReport(service('oops', { status: 503 }), at(NOW + 7 * 60_000))
		).toBeNull();
	});
});
