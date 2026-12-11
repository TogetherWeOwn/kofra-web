export type FunnelStep = 'pricing_view';

export interface FunnelDataset {
	writeDataPoint(point: { indexes?: string[]; blobs?: string[]; doubles?: number[] }): void;
}

const BOT =
	/bot|crawl|spider|slurp|preview|fetch|monitor|lighthouse|curl|wget|python|go-http|java\/|httpclient|node-fetch|axios|okhttp/i;

export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent);

export function countStep(dataset: FunnelDataset | undefined, step: FunnelStep) {
	if (!dataset) return;
	try {
		dataset.writeDataPoint({ indexes: [step], blobs: [step, ''], doubles: [1] });
	} catch {}
}
