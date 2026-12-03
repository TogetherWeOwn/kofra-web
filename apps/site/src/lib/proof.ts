// "Built on Kofra": measured figures from systems that run on Kofra, shown on /status. The
// numbers come only from the API (see server/proof.ts); this file holds the fixed wording and
// the formatting. A system appears only when the API publishes figures for it.

export const proofSystems = [
	{
		id: 'kofra',
		name: 'Kofra',
		summary:
			"Kofra's own synthetic checks upload and download test files through the public S3 API."
	},
	{
		id: 'riaklo-mail',
		name: 'Riaklo Mail',
		summary: 'A webmail service built on Kofra. Figures come from its production storage traffic.'
	},
	{
		id: 'riaklo-drive',
		name: 'Riaklo Drive',
		summary: 'A file service built on Kofra. Figures come from its production storage traffic.'
	}
] as const;

export type ProofSystemId = (typeof proofSystems)[number]['id'];

/** Published figures for one system. A missing figure is null and is not shown. */
export interface ProofMetrics {
	/** Requests or checks measured in the window. */
	checks: number | null;
	/** Checks that failed, out of `checks`. Availability is worked out here, exactly. */
	failed_checks: number | null;
	upload_p50_ms: number | null;
	upload_p95_ms: number | null;
	/** Time to first byte. */
	download_p50_ms: number | null;
	download_p95_ms: number | null;
	stored_bytes: number | null;
	objects: number | null;
}

export interface ProofReport {
	/** When the API computed the figures (UTC, `YYYY-MM-DDTHH:MM:SSZ`). */
	generatedAt: string;
	windowDays: number;
	systems: ({ id: ProofSystemId } & ProofMetrics)[];
}

const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/**
 * The share of checks that succeeded, cut (not rounded) to two decimals in exact integer
 * arithmetic, so it reads 100% only when no check failed.
 */
export function formatAvailability(checks: number, failed: number): string {
	const bp = (BigInt(checks - failed) * 10000n) / BigInt(checks);
	const fraction = String(bp % 100n)
		.padStart(2, '0')
		.replace(/0+$/, '');
	return `${bp / 100n}${fraction ? `.${fraction}` : ''}%`;
}

export const formatMs = (ms: number) => `${integer.format(Math.round(ms))} ms`;

export const formatCount = (n: number) => integer.format(n);

/** Decimal units, as storage is billed. */
export function formatBytes(bytes: number): string {
	const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
	let value = bytes;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit++;
	}
	const digits = unit === 0 || value >= 100 ? 0 : 1;
	return `${value.toFixed(digits)} ${units[unit]}`;
}

/** The figures to show for a system, in order, skipping any that were not published. */
export function proofRows(m: ProofMetrics): { label: string; value: string }[] {
	const rows: { label: string; value: string }[] = [];
	if (m.checks !== null && m.failed_checks !== null)
		rows.push({ label: 'Availability', value: formatAvailability(m.checks, m.failed_checks) });
	if (m.checks !== null) rows.push({ label: 'Measured requests', value: formatCount(m.checks) });
	if (m.upload_p50_ms !== null)
		rows.push({ label: 'Upload, median', value: formatMs(m.upload_p50_ms) });
	if (m.upload_p95_ms !== null)
		rows.push({ label: 'Upload, 95th percentile', value: formatMs(m.upload_p95_ms) });
	if (m.download_p50_ms !== null)
		rows.push({ label: 'Download first byte, median', value: formatMs(m.download_p50_ms) });
	if (m.download_p95_ms !== null)
		rows.push({
			label: 'Download first byte, 95th percentile',
			value: formatMs(m.download_p95_ms)
		});
	if (m.stored_bytes !== null)
		rows.push({ label: 'Data stored', value: formatBytes(m.stored_bytes) });
	if (m.objects !== null) rows.push({ label: 'Objects stored', value: formatCount(m.objects) });
	return rows;
}
