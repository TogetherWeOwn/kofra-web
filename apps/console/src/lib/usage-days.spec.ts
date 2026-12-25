import { describe, expect, it } from 'vitest';
import { storedDay } from './usage-days.js';

describe('storedDay', () => {
	it.each([
		{ bytes: 0, measured: true, value: 0 },
		{ bytes: 0, measured: false, value: 'Not measured' },
		{ bytes: 0, measured: undefined, value: 'Unknown' },
		{ bytes: 4096, measured: true, value: 4096 },
		{ bytes: 4096, measured: false, value: 'Not measured' },
		{ bytes: 4096, measured: undefined, value: 'Unknown' }
	])('reads $bytes bytes with measured $measured as $value', ({ bytes, measured, value }) => {
		const day = {
			day: '2026-11-20',
			status: 'final' as const,
			peak_stored_bytes: bytes,
			peak_stored_bytes_measured: measured,
			uploaded_bytes: 0,
			// The opposite of the storage flag: it must not change the storage reading.
			uploaded_bytes_measured: !measured,
			downloaded_bytes: 0,
			requests_approx: 0
		};
		expect(storedDay(day)).toEqual({ day: '2026-11-20', value, provisional: false });
	});
});
