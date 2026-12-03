// The "Built on Kofra" figures for /status, read from the API through a service binding.
// Nothing here invents a number: any doubt about the answer (missing binding, error, timeout,
// malformed or stale report) shows the page without figures.
import {
	proofSystems,
	type ProofMetrics,
	type ProofReport,
	type ProofSystemId
} from '#lib/proof.js';
import { readCapped, type PlansService } from './plans.js';

export const PROOF_URL = 'https://api.kofra.app/public/v1/proof';
/** Longest the page waits for the API. */
const TIMEOUT_MS = 1000;
/** A good report is reused for five minutes. */
const FRESH_MS = 5 * 60 * 1000;
/** Figures computed longer ago than this are not shown as current. */
const MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** Clock skew allowed for a report dated slightly in the future. */
const SKEW_MS = 5 * 60 * 1000;
const MAX_BYTES = 16 * 1024;
const MAX_SYSTEMS = 20;
const MAX_MS = 10 * 60 * 1000;

const known = new Set<string>(proofSystems.map((s) => s.id));
const metricKeys = [
	'checks',
	'failed_checks',
	'upload_p50_ms',
	'upload_p95_ms',
	'download_p50_ms',
	'download_p95_ms',
	'stored_bytes',
	'objects'
] as const satisfies readonly (keyof ProofMetrics)[];

const isCount = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
const isMs = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_MS;
const valid: Record<(typeof metricKeys)[number], (v: unknown) => boolean> = {
	checks: (v) => isCount(v) && (v as number) > 0,
	failed_checks: isCount,
	upload_p50_ms: isMs,
	upload_p95_ms: isMs,
	download_p50_ms: isMs,
	download_p95_ms: isMs,
	stored_bytes: isCount,
	objects: isCount
};

function parseSystem(v: unknown): ({ id: string } & ProofMetrics) | null {
	if (typeof v !== 'object' || v === null) return null;
	const o = v as Record<string, unknown>;
	if (typeof o.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(o.id)) return null;
	const m = {} as ProofMetrics;
	for (const key of metricKeys) {
		const value = o[key] ?? null;
		if (value !== null && !valid[key](value)) return null;
		m[key] = value as number | null;
	}
	if (m.failed_checks !== null && (m.checks === null || m.failed_checks > m.checks)) return null;
	if (m.upload_p50_ms !== null && m.upload_p95_ms !== null && m.upload_p95_ms < m.upload_p50_ms)
		return null;
	if (
		m.download_p50_ms !== null &&
		m.download_p95_ms !== null &&
		m.download_p95_ms < m.download_p50_ms
	)
		return null;
	return { id: o.id, ...m };
}

/**
 * The API's report if every field is well formed and it is recent, else null. Systems this
 * site has no wording for, and systems with no figures, are left out.
 */
export function parseProofReport(v: unknown, now = Date.now()): ProofReport | null {
	if (typeof v !== 'object' || v === null) return null;
	const o = v as Record<string, unknown>;
	if (
		typeof o.generated_at !== 'string' ||
		!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(o.generated_at) ||
		!Number.isInteger(o.window_days) ||
		(o.window_days as number) < 1 ||
		(o.window_days as number) > 366 ||
		!Array.isArray(o.systems) ||
		o.systems.length > MAX_SYSTEMS
	)
		return null;
	const at = Date.parse(o.generated_at);
	if (
		!Number.isFinite(at) ||
		new Date(at).toISOString() !== o.generated_at.replace('Z', '.000Z') ||
		at > now + SKEW_MS ||
		now - at > MAX_AGE_MS
	)
		return null;
	const systems = o.systems.map(parseSystem);
	if (systems.some((s) => s === null)) return null;
	const ids = systems.map((s) => s!.id);
	if (new Set(ids).size !== ids.length) return null;
	const shown = systems.filter(
		(s): s is { id: ProofSystemId } & ProofMetrics =>
			known.has(s!.id) && metricKeys.some((k) => s![k] !== null)
	);
	if (!shown.length) return null;
	// Always in the site's order, whatever order the API used.
	const order = proofSystems.map((s) => s.id as string);
	shown.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
	return { generatedAt: o.generated_at, windowDays: o.window_days as number, systems: shown };
}

const countKeys = new Set(['checks', 'failed_checks', 'stored_bytes', 'objects']);

/**
 * JSON.parse, except that a count must be written as a plain whole number. JSON.parse rounds
 * before the parser sees the value (`1e-324` becomes 0, `9007199254740990.9` a whole number), so
 * the literal text is checked. Where the runtime gives no source text, counts fail closed.
 */
export function parseJson(text: string): unknown {
	return JSON.parse(text, function (key, value, context?: { source?: string }) {
		if (!countKeys.has(key) || typeof value !== 'number') return value;
		return /^(?:0|[1-9]\d{0,15})$/.test(context?.source ?? '') ? value : NaN;
	} as (this: unknown, key: string, value: unknown) => unknown);
}

let cached: { at: number; report: ProofReport } | null = null;
let inflight: Promise<ProofReport | 'off' | null> | null = null;

/** Test hook: forget the cached report and any refresh in flight. */
export function resetProofCache() {
	cached = null;
	inflight = null;
}

async function refresh(service: PlansService, now: number): Promise<ProofReport | 'off' | null> {
	try {
		const response = await service.fetch(
			new Request(PROOF_URL, {
				headers: { accept: 'application/json' },
				redirect: 'manual',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			})
		);
		if (response.status === 404) {
			// Withdrawn: no copy may keep showing figures.
			await response.body?.cancel().catch(() => {});
			cached = null;
			return 'off';
		}
		if (!response.ok) {
			await response.body?.cancel().catch(() => {});
			return null;
		}
		const text = await readCapped(response, MAX_BYTES);
		if (text === null) return null;
		const report = parseProofReport(parseJson(text), now);
		if (report) cached = { at: now, report };
		return report;
	} catch {
		return null;
	}
}

/**
 * The current report, or null when the binding is missing (the release has not switched the
 * figures on), the API withdrew them (404), or it is slow, failing or malformed. A good report
 * is reused for five minutes, never once its figures are over 48 hours old. Any failed refresh
 * drops it: no figure is shown that the API did not just confirm.
 */
export async function loadProofReport(
	service: PlansService | undefined,
	clock: () => number = Date.now
): Promise<ProofReport | null> {
	if (!service) return null;
	const now = clock();
	const current = (r: ProofReport) => clock() - Date.parse(r.generatedAt) <= MAX_AGE_MS;
	if (cached && now - cached.at < FRESH_MS && current(cached.report)) return cached.report;
	cached = null;
	const result = await (inflight ??= refresh(service, now).finally(() => {
		inflight = null;
	}));
	// Checked again on the way out: the refresh may have been started (or joined) just before
	// the figures turned 48 hours old.
	return result === 'off' || result === null || !current(result) ? null : result;
}
