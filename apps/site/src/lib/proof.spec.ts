import { describe, expect, it } from 'vitest';
import { formatBytes, formatPercent, proofRows, proofSystems } from './proof.js';

describe('proof formatting', () => {
	it('rounds availability down, so it never overstates', () => {
		expect(formatPercent(99.996)).toBe('99.99%');
		expect(formatPercent(99.999999999995)).toBe('99.99%');
		expect(formatPercent(0.001)).toBe('0%');
		expect(formatPercent(50.5)).toBe('50.5%');
		expect(formatPercent(99.99)).toBe('99.99%');
		expect(formatPercent(99.9)).toBe('99.9%');
		expect(formatPercent(100)).toBe('100%');
		expect(formatPercent(0)).toBe('0%');
	});

	it('uses decimal storage units', () => {
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(1_500_000_000)).toBe('1.5 GB');
		expect(formatBytes(250_000_000_000_000)).toBe('250 TB');
	});

	it('shows only the published figures', () => {
		const rows = proofRows({
			checks: 1200,
			availability_pct: 99.95,
			upload_p50_ms: null,
			upload_p95_ms: null,
			download_p50_ms: 12.4,
			download_p95_ms: null,
			stored_bytes: null,
			objects: null
		});
		expect(rows).toEqual([
			{ label: 'Availability', value: '99.95%' },
			{ label: 'Measured requests', value: '1,200' },
			{ label: 'Download first byte, median', value: '12 ms' }
		]);
	});

	it('keeps every figure out of the fixed wording (figures come only from the API)', () => {
		for (const s of proofSystems) expect(`${s.name} ${s.summary}`).not.toMatch(/(?<![A-Z])\d/);
	});
});
