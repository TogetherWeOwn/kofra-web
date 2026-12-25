import type { Upstream } from './config.js';
import { apiResponseReference } from './support-reference.js';

export interface BillingState {
	plan: string | null;
	status: string;
	capacity_status: 'awaiting_payment' | 'paid' | 'paused';
	/** The subscription runs in Stripe without a card. Older APIs do not send this. */
	card_missing?: boolean;
	checkout: boolean;
	checkout_unavailable: boolean;
	preferred_plan: string | null;
	portal: boolean;
	options: {
		id: string;
		label: string;
		amount: number;
		first_term_amount: number | null;
		minimum_monthly: number | null;
		founders_spots_left: number | null;
		interval: 'month' | 'year';
		interval_count: number;
		capacity_tb: number | null;
		downloads_tb: number | null;
	}[];
	terms: {
		revision: string;
		seller_legal_name: string;
		seller_address: string;
		support_email: string;
		clauses: { title: string; text: string }[];
	};
	pricing: {
		download_multiple: number;
		extra_per_gb: number;
		annual_auto_renew: boolean;
		refund_window_days: number;
		tax_inclusive_regions: string[];
	};
	actions: { cancel: boolean; withdraw: boolean; pending: boolean; ends_at?: number | null };
	usage: { stored_bytes: number | null; stored_gb_month: number | null; requests: number | null };
}

const path = '/billing/v1/';
export interface CheckoutSelection {
	plan: string;
	auto_renew_consent: boolean;
	terms_revision: string;
	start_now: boolean;
	tax_region: 'EU' | 'UK' | 'other';
}

type ApiFetch = NonNullable<App.Locals['apiFetch']>;
const maxWebhookBytes = 1024 * 1024;

export class BillingError extends Error {
	constructor(
		readonly status: number,
		readonly requestId?: string
	) {
		super('Billing request failed.');
	}
}

async function call<T>(fetch: ApiFetch, operation: string, init?: RequestInit): Promise<T> {
	try {
		const response = await fetch(path + operation, init);
		if (!response.ok)
			throw new BillingError(response.status, apiResponseReference(response.headers));
		return (await response.json()) as T;
	} catch (err) {
		if (err instanceof BillingError) throw err;
		throw new BillingError(503);
	}
}

/** The API calls every inactive plan paused, also one whose first payment is not confirmed yet. */
async function readState(fetch: ApiFetch): Promise<BillingState> {
	const state = await call<BillingState>(fetch, 'state');
	return state.status === 'checkout_pending' &&
		state.capacity_status === 'paused' &&
		!state.card_missing
		? { ...state, capacity_status: 'awaiting_payment' }
		: state;
}

export async function getBilling(fetch: ApiFetch, signal?: AbortSignal): Promise<BillingState> {
	if (!signal) return readState(fetch);
	if (signal.aborted) throw new BillingError(503);

	// Workerd service bindings can reject a serialized AbortSignal. Bound the wait
	// for this read, including JSON parsing, in the console Worker instead.
	const deadline = Promise.withResolvers<never>();
	const onAbort = () => deadline.reject(new BillingError(503));
	signal.addEventListener('abort', onAbort, { once: true });
	try {
		return await Promise.race([readState(fetch), deadline.promise]);
	} finally {
		signal.removeEventListener('abort', onAbort);
	}
}

export async function openBilling(
	fetch: ApiFetch,
	operation: 'checkout' | 'portal',
	selection?: CheckoutSelection
): Promise<string> {
	const { url } = await call<{ url: string }>(fetch, operation, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(selection ?? {})
	});
	const host = operation === 'checkout' ? 'checkout' : 'billing';
	if (typeof url !== 'string' || !url.startsWith(`https://${host}.stripe.com/`))
		throw new BillingError(502);
	return url;
}

export async function firstPutStored(fetch: ApiFetch): Promise<boolean> {
	const { stored } = await call<{ stored: unknown }>(fetch, 'first-put', { method: 'POST' });
	return stored === true;
}

export async function requestBillingAction(fetch: ApiFetch, action: 'cancel' | 'withdraw') {
	await call<{ received: true }>(fetch, action, { method: 'POST' });
}

export async function forwardStripeWebhook(api: Upstream, request: Request): Promise<Response> {
	const reply = (status: number) =>
		new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
	if (request.method !== 'POST') return reply(405);
	const signature = request.headers.get('Stripe-Signature');
	if (!signature || signature.length > 4096 || !request.body) return reply(400);
	const length = request.headers.get('Content-Length');
	if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxWebhookBytes))
		return reply(413);
	try {
		const reader = request.body.getReader();
		let bytes = new Uint8Array(4096);
		let size = 0;
		try {
			for (;;) {
				const chunk = await reader.read();
				if (chunk.done) break;
				const next = size + chunk.value.byteLength;
				if (next > maxWebhookBytes) {
					void reader.cancel().catch(() => {});
					return reply(413);
				}
				if (next > bytes.byteLength) {
					const larger = new Uint8Array(
						Math.min(maxWebhookBytes, Math.max(next, bytes.byteLength * 2))
					);
					larger.set(bytes);
					bytes = larger;
				}
				bytes.set(chunk.value, size);
				size = next;
			}
		} finally {
			reader.releaseLock();
		}
		const headers = new Headers({ 'Stripe-Signature': signature });
		const response = await api.fetch(
			new Request('https://api.kofra.app/billing/v1/webhook', {
				method: 'POST',
				headers,
				body: bytes.subarray(0, size),
				redirect: 'manual'
			})
		);
		return reply([204, 400, 404, 413, 503].includes(response.status) ? response.status : 502);
	} catch {
		return reply(503);
	}
}
