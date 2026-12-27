import { describe, expect, it } from 'vitest';
import { usageCsv } from './csv.js';

describe('usageCsv', () => {
	it('writes a header and one row per day', () => {
		const csv = usageCsv([
			{
				day: '2026-11-19',
				status: 'final',
				peak_stored_bytes: 1,
				uploaded_bytes: 2,
				downloaded_bytes: 3,
				requests_approx: 4
			},
			{
				day: '2026-11-20',
				status: 'provisional',
				peak_stored_bytes: 5,
				uploaded_bytes: 6,
				downloaded_bytes: 7,
				requests_approx: 8
			}
		]);
		expect(csv).toBe(
			'day,status,peak_stored_bytes,uploaded_bytes,downloaded_bytes,requests_approx,peak_stored_bytes_measured,uploaded_bytes_measured\r\n2026-11-19,final,1,2,3,4,,\r\n2026-11-20,provisional,5,6,7,8,,\r\n'
		);
	});

	it.each([
		{ peak: undefined, uploaded: undefined, cells: ',' },
		{ peak: undefined, uploaded: false, cells: ',false' },
		{ peak: undefined, uploaded: true, cells: ',true' },
		{ peak: false, uploaded: undefined, cells: 'false,' },
		{ peak: false, uploaded: false, cells: 'false,false' },
		{ peak: false, uploaded: true, cells: 'false,true' },
		{ peak: true, uploaded: undefined, cells: 'true,' },
		{ peak: true, uploaded: false, cells: 'true,false' },
		{ peak: true, uploaded: true, cells: 'true,true' }
	])('exports stored $peak and uploaded $uploaded as "$cells"', ({ peak, uploaded, cells }) => {
		const csv = usageCsv([
			{
				day: '2026-11-20',
				status: 'final',
				peak_stored_bytes: 0,
				peak_stored_bytes_measured: peak,
				uploaded_bytes: 0,
				uploaded_bytes_measured: uploaded,
				downloaded_bytes: 3,
				requests_approx: 4
			}
		]);
		expect(csv.split('\r\n')[1]).toBe(`2026-11-20,final,0,0,3,4,${cells}`);
	});
});
