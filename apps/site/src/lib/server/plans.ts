// The public price list for /pricing, read from the API's catalogue (the same catalogue the
// console's Checkout uses, so the page cannot advertise a price the API would not charge).
// Nothing here invents a price: any doubt about the answer shows the page without prices.

export interface PublicPlan {
	id: string;
	label: string;
	/** Dollars per interval (per TB for usage plans, per block for capacity plans). */
	amount: number;
	first_term_amount: number | null;
	minimum_monthly: number | null;
	founders_spots_left: number | null;
	interval: 'month' | 'year';
	interval_count: number;
	capacity_tb: number | null;
	downloads_tb: number | null;
}

export interface PriceList {
	currency: 'usd';
	download_multiple: number;
	extra_per_gb: number;
	plans: PublicPlan[];
}

/** Anything that answers fetch, such as a service binding. */
export interface PlansService {
	fetch(request: Request): Promise<Response>;
}

export const PLANS_URL = 'https://api.kofra.app/public/v1/plans';
/** Longest a background refresh may take. */
const TIMEOUT_MS = 1500;
/** Total response budget for the shared off-marker check and catalogue refresh. */
export const COLD_WAIT_MS = 300;
/** A list is used as is for five minutes, then served once more while a refresh runs. */
const FRESH_MS = 5 * 60 * 1000;
const STALE_MS = 60 * 60 * 1000;
const MAX_PLANS = 12;
const MAX_BYTES = 64 * 1024;

const money = (v: unknown): v is number =>
	typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e6;
const moneyOrNull = (v: unknown) => v === null || money(v);
const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
const sizeOrNull = (v: unknown) =>
	v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e6);

function parsePlan(v: unknown): PublicPlan | null {
	if (typeof v !== 'object' || v === null) return null;
	const p = v as Record<string, unknown>;
	if (
		typeof p.id !== 'string' ||
		!/^[a-z0-9_-]{1,40}$/.test(p.id) ||
		typeof p.label !== 'string' ||
		!p.label.trim() ||
		p.label.length > 100 ||
		!money(p.amount) ||
		p.amount <= 0 ||
		!moneyOrNull(p.first_term_amount) ||
		!moneyOrNull(p.minimum_monthly) ||
		!(p.founders_spots_left === null || count(p.founders_spots_left)) ||
		(p.interval !== 'month' && p.interval !== 'year') ||
		!count(p.interval_count) ||
		p.interval_count < 1 ||
		p.interval_count > 36 ||
		!sizeOrNull(p.capacity_tb) ||
		!sizeOrNull(p.downloads_tb)
	)
		return null;
	return {
		id: p.id,
		label: p.label.trim(),
		amount: p.amount,
		first_term_amount: p.first_term_amount as number | null,
		minimum_monthly: p.minimum_monthly as number | null,
		founders_spots_left: p.founders_spots_left as number | null,
		interval: p.interval,
		interval_count: p.interval_count,
		capacity_tb: p.capacity_tb as number | null,
		downloads_tb: p.downloads_tb as number | null
	};
}

/** The API's answer if every field is well formed, else null (the page then shows no prices). */
export function parsePriceList(v: unknown): PriceList | null {
	if (typeof v !== 'object' || v === null) return null;
	const o = v as Record<string, unknown>;
	if (
		o.currency !== 'usd' ||
		!money(o.download_multiple) ||
		!money(o.extra_per_gb) ||
		!Array.isArray(o.plans) ||
		o.plans.length === 0 ||
		o.plans.length > MAX_PLANS
	)
		return null;
	const plans = o.plans.map(parsePlan);
	if (plans.some((p) => p === null)) return null;
	const ids = new Set(plans.map((p) => p!.id));
	if (ids.size !== plans.length) return null;
	return {
		currency: 'usd',
		download_multiple: o.download_multiple,
		extra_per_gb: o.extra_per_gb,
		plans: plans as PublicPlan[]
	};
}

let cached: { at: number; list: PriceList } | null = null;
let inflight: Promise<Refreshed> | null = null;

/** Test hook: forget the cached list and any refresh in flight. */
export function resetPriceCache() {
	cached = null;
	inflight = null;
}

/** A shared cache (Cloudflare's `caches.default`), so new isolates start warm. */
export interface EdgeCache {
	match(key: string): Promise<Response | undefined>;
	put(key: string, response: Response): Promise<void>;
	delete(key: string): Promise<boolean>;
}

export interface LoadOptions {
	now?: number;
	/** Keeps a refresh running after the response is sent. */
	waitUntil?: (promise: Promise<unknown>) => void;
	edge?: { cache: EdgeCache; key: string };
	coldWaitMs?: number;
}

/** The body as text, or null past `max` bytes (the read stops there). */
export async function readCapped(response: Response, max: number): Promise<string | null> {
	if (Number(response.headers.get('content-length') ?? '0') > max) {
		await response.body?.cancel().catch(() => {});
		return null;
	}
	if (!response.body) return '';
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > max) {
			await reader.cancel().catch(() => {});
			return null;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(size);
	let at = 0;
	for (const c of chunks) {
		bytes.set(c, at);
		at += c.byteLength;
	}
	return new TextDecoder().decode(bytes);
}

async function parseResponse(response: Response): Promise<PriceList | null> {
	if (!response.ok) {
		await response.body?.cancel().catch(() => {});
		return null;
	}
	const text = await readCapped(response, MAX_BYTES);
	if (text === null) return null;
	try {
		return parsePriceList(JSON.parse(text));
	} catch {
		return null;
	}
}

const FETCHED_AT = 'x-kofra-fetched-at';
/** The shared marker that the price list is switched off (kept five minutes). */
const offKey = (key: string) => `${key}.off`;

/** A refresh's outcome: a list, "off" (the API has no price list: self-serve is off), or null. */
type Refreshed = PriceList | 'off' | null;

async function refresh(service: PlansService, o: LoadOptions, now: number): Promise<Refreshed> {
	try {
		const hit = await o.edge?.cache.match(o.edge.key).catch(() => undefined);
		// A late write can outlive an off marker. Use the fetch time so that an old list
		// cannot become fresh again when its shared entry is written.
		const fetchedAt = Number(hit?.headers.get(FETCHED_AT) ?? NaN);
		if (hit && Number.isFinite(fetchedAt) && now - fetchedAt < FRESH_MS) {
			const fromEdge = await parseResponse(hit);
			if (fromEdge) {
				cached = { at: fetchedAt, list: fromEdge };
				return fromEdge;
			}
		}
		const response = await service.fetch(
			new Request(PLANS_URL, {
				headers: { accept: 'application/json' },
				redirect: 'manual',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			})
		);
		if (response.status === 404) {
			// Switched off: no copy may keep showing prices, here or in this data centre.
			await response.body?.cancel().catch(() => {});
			cached = null;
			if (o.edge) {
				await o.edge.cache.delete(o.edge.key).catch(() => false);
				// Tells the other isolates in this data centre, which may still hold a list.
				await o.edge.cache
					.put(
						offKey(o.edge.key),
						new Response('off', { headers: { 'cache-control': 'max-age=300' } })
					)
					.catch(() => {});
			}
			return 'off';
		}
		const list = await parseResponse(response);
		if (list) {
			cached = { at: now, list };
			if (o.edge) {
				const write = o.edge.cache
					.put(
						o.edge.key,
						new Response(JSON.stringify(list), {
							headers: {
								'content-type': 'application/json',
								'cache-control': 'max-age=300',
								[FETCHED_AT]: String(now)
							}
						})
					)
					.catch(() => {});
				// The validated list can render while this copy warms other isolates.
				if (o.waitUntil) o.waitUntil(write);
				else await write;
			}
		}
		return list;
	} catch {
		return null;
	}
}

/**
 * The live price list, or null when the service is missing, switched off, slow, failing or
 * malformed. Checking the shared off marker and refreshing the list share COLD_WAIT_MS.
 * If the marker check is late, show no prices. Once it clears, use a fresh list (under five
 * minutes) at once, or wait for a refresh. If the refresh fails or runs out of time, use a
 * list up to an hour old and let any pending refresh finish in the background. A 404
 * (self-serve off) clears cached copies. Failures are never cached.
 */
export async function loadPriceList(
	service: PlansService | undefined,
	o: LoadOptions = {}
): Promise<PriceList | null> {
	if (!service) return null;
	const now = o.now ?? Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<'late'>((resolve) => {
		timer = setTimeout(() => resolve('late'), o.coldWaitMs ?? COLD_WAIT_MS);
	});
	try {
		if (o.edge) {
			const off = await Promise.race([
				o.edge.cache.match(offKey(o.edge.key)).catch(() => undefined),
				late
			]);
			// Without a timely check, a cached list might still advertise a switched-off catalogue.
			if (off === 'late') return null;
			if (off) {
				cached = null;
				return null;
			}
		}
		if (cached && now - cached.at < FRESH_MS) return cached.list;
		const running = (inflight ??= refresh(service, o, now).finally(() => {
			inflight = null;
		}));
		const first = await Promise.race([running, late]);
		if (first === 'late') o.waitUntil?.(running);
		if (first === 'off') return null;
		if (first !== 'late' && first !== null) return first;
		return cached && now - cached.at < STALE_MS ? cached.list : null;
	} finally {
		clearTimeout(timer);
	}
}

/** `value` if it is exactly an https origin (no path, query or credentials), else null. */
export function httpsOrigin(value: string | undefined): string | null {
	if (!value) return null;
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && url.origin === value ? value : null;
	} catch {
		return null;
	}
}
