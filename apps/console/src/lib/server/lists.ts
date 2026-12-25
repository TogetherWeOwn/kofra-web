// The API lists daily usage and the event feed oldest first; the first page is not the latest.
import type { ApiEvent, Kofra, UsageDay } from '@kofra/api';

const DAY = 86_400_000;

export async function recentDays(api: Kofra, days: number, now = Date.now()): Promise<UsageDay[]> {
	const after = new Date(now - (days + 1) * DAY).toISOString().slice(0, 10);
	const out: UsageDay[] = [];
	let cursor: string | undefined;
	do {
		const page = await api.usage.days({ after, limit: 200, cursor });
		out.push(...page.data);
		cursor = page.next_cursor ?? undefined;
	} while (cursor);
	return out.slice(-days);
}

export async function allDays(api: Kofra): Promise<UsageDay[]> {
	const out: UsageDay[] = [];
	let cursor: string | undefined;
	do {
		const page = await api.usage.days({ limit: 200, cursor });
		out.push(...page.data);
		cursor = page.next_cursor ?? undefined;
	} while (cursor);
	return out;
}

/**
 * The newest n events, newest first, or null when an empty page is not reached
 * within maxCalls. The event feed's next_cursor is never null, so only an empty
 * page confirms the end (up to 2,000 events across 10 full pages plus that page).
 */
export async function latestEvents(
	api: Kofra,
	n: number,
	maxCalls = 11
): Promise<ApiEvent[] | null> {
	const keep: ApiEvent[] = [];
	const seen = new Set<string>();
	let cursor: string | undefined;
	for (let i = 0; i < maxCalls; i++) {
		const page = await api.events.list({ limit: 200, cursor });
		if (page.data.length === 0) return keep.toReversed();
		keep.push(...page.data);
		keep.splice(0, Math.max(0, keep.length - n));
		if (!page.next_cursor || seen.has(page.next_cursor)) return null;
		seen.add(page.next_cursor);
		cursor = page.next_cursor;
	}
	return null;
}
