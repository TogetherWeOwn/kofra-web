import type { UsageDay } from './usage-days.js';

/** RFC 4180 CSV: CRLF rows, quoted fields with doubled quotes. An omitted measured flag stays empty. */
export function usageCsv(days: UsageDay[]): string {
	const head =
		'day,status,peak_stored_bytes,uploaded_bytes,downloaded_bytes,requests_approx,peak_stored_bytes_measured,uploaded_bytes_measured';
	const esc = (v: string | number | boolean) => {
		const s = String(v);
		return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	const rows = days.map((d) =>
		[
			d.day,
			d.status,
			d.peak_stored_bytes,
			d.uploaded_bytes,
			d.downloaded_bytes,
			d.requests_approx,
			d.peak_stored_bytes_measured ?? '',
			d.uploaded_bytes_measured ?? ''
		]
			.map(esc)
			.join(',')
	);
	return [head, ...rows].join('\r\n') + '\r\n';
}
