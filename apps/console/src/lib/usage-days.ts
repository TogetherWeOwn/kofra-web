import type { UsageDay } from '@kofra/api';
import type { DayValue } from './charts/scale.js';

/** Without the measured flag an amount can be a placeholder, so it reads as unknown. */
export function storedDay(d: UsageDay): DayValue {
	const day = { day: d.day, provisional: d.status !== 'final' };
	if (d.peak_stored_bytes_measured === false) return { ...day, value: 'Not measured' };
	return { ...day, value: d.peak_stored_bytes_measured ? d.peak_stored_bytes : 'Unknown' };
}
