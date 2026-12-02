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
const TIMEOUT_MS = 1500;
const FRESH_MS = 5 * 60 * 1000;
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
		p.label.length > 60 ||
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

/** Test hook: forget the cached list. */
export function resetPriceCache() {
	cached = null;
}

/**
 * The live price list, or null when the service is missing, slow, failing or malformed.
 * A good answer is kept in the isolate for five minutes; a failure is never cached, so the
 * next request tries again, and a stale list is never served past its five minutes.
 */
export async function loadPriceList(
	service: PlansService | undefined,
	now = Date.now()
): Promise<PriceList | null> {
	if (!service) return null;
	if (cached && now - cached.at < FRESH_MS) return cached.list;
	try {
		const response = await service.fetch(
			new Request(PLANS_URL, {
				headers: { accept: 'application/json' },
				redirect: 'manual',
				signal: AbortSignal.timeout(TIMEOUT_MS)
			})
		);
		if (!response.ok) return null;
		const length = Number(response.headers.get('content-length') ?? '0');
		if (length > MAX_BYTES) return null;
		const text = await response.text();
		if (text.length > MAX_BYTES) return null;
		const list = parsePriceList(JSON.parse(text));
		if (list) cached = { at: now, list };
		return list;
	} catch {
		return null;
	}
}
