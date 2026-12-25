import type { UsageDay as VendoredDay } from '@kofra/api';
import type { DayValue } from './charts/scale.js';

/** The vendored contract predates these flags. False marks a placeholder; no flag means unknown. */
export type UsageDay = VendoredDay & {
	peak_stored_bytes_measured?: boolean;
	uploaded_bytes_measured?: boolean;
};

export function storedDay(d: UsageDay): DayValue {
	const day = { day: d.day, provisional: d.status !== 'final' };
	if (d.peak_stored_bytes_measured === false) return { ...day, value: 'Not measured' };
	// Rows without the flag still carry real amounts, but their zero can be a placeholder.
	if (d.peak_stored_bytes === 0 && !d.peak_stored_bytes_measured)
		return { ...day, value: 'Unknown' };
	return { ...day, value: d.peak_stored_bytes };
}
