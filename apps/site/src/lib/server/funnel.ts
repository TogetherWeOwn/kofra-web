// Server-side funnel counts (pricing_view here; the API counts checkout_start, paid and
// first_put). A data point holds the step name and nothing else: no address, user agent,
// cookie or identifier, so a count can never be tied to a visitor.

export type FunnelStep = 'pricing_view';

export interface FunnelDataset {
	writeDataPoint(point: { indexes?: string[]; blobs?: string[]; doubles?: number[] }): void;
}

// Crawlers, link previews and monitors. Used only to skip the count; never stored.
const BOT =
	/bot|crawl|spider|slurp|preview|fetch|monitor|lighthouse|curl|wget|python|go-http|java\/|httpclient|node-fetch|axios|okhttp/i;

export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent);

/** Counts one step. A missing dataset or a write error never affects the page. */
export function countStep(dataset: FunnelDataset | undefined, step: FunnelStep) {
	if (!dataset) return;
	try {
		dataset.writeDataPoint({ indexes: [step], blobs: [step, ''], doubles: [1] });
	} catch {
		// Counting is best effort.
	}
}
