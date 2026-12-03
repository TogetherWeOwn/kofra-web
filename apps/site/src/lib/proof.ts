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
	/** Share of checks that succeeded, 0 to 100. */
	availability_pct: number | null;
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
 * Cut, not rounded, to two decimals of the number as written, so 99.996% never reads as 100%
 * (and floating-point error cannot push it up). Values from 0.01 to 100 never print in
 * exponent form.
 */
export function formatPercent(pct: number): string {
	const [whole, fraction = ''] = (pct < 0.01 ? '0' : String(pct)).split('.');
	const kept = fraction.slice(0, 2).replace(/0+$/, '');
	return `${whole}${kept ? `.${kept}` : ''}%`;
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
	if (m.availability_pct !== null)
		rows.push({ label: 'Availability', value: formatPercent(m.availability_pct) });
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
