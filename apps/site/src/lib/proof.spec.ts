import { describe, expect, it } from 'vitest';
import { formatAvailability, formatBytes, proofRows, proofSystems } from './proof.js';

describe('proof formatting', () => {
	it('works out availability exactly and cuts it, so it never overstates', () => {
		expect(formatAvailability(100_000, 4)).toBe('99.99%');
		expect(formatAvailability(Number.MAX_SAFE_INTEGER, 1)).toBe('99.99%');
		expect(formatAvailability(1000, 1)).toBe('99.9%');
		expect(formatAvailability(200, 99)).toBe('50.5%');
		expect(formatAvailability(7, 0)).toBe('100%');
		expect(formatAvailability(3, 1)).toBe('66.66%');
		expect(formatAvailability(5, 5)).toBe('0%');
	});

	it('uses decimal storage units', () => {
		expect(formatBytes(512)).toBe('512 B');
		expect(formatBytes(1_500_000_000)).toBe('1.5 GB');
		expect(formatBytes(250_000_000_000_000)).toBe('250 TB');
	});

	it('shows only the published figures', () => {
		const rows = proofRows({
			checks: 1200,
			failed_checks: 1,
			upload_p50_ms: null,
			upload_p95_ms: null,
			download_p50_ms: 12.4,
			download_p95_ms: null,
			stored_bytes: null,
			objects: null
		});
		expect(rows).toEqual([
			{ label: 'Availability', value: '99.91%' },
			{ label: 'Measured requests', value: '1,200' },
			{ label: 'Download first byte, median', value: '12 ms' }
		]);
	});

	it('keeps every figure out of the fixed wording (figures come only from the API)', () => {
		for (const s of proofSystems) expect(`${s.name} ${s.summary}`).not.toMatch(/(?<![A-Z])\d/);
	});
});
