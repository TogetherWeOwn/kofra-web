import { PENDING_RETENTION_S, TOKEN_TTL_S, purgeExpired } from '#lib/waitlist-purge.js';
import {
	operator,
	sellerLegalName,
	supportEmail
} from '../../../../../packages/billing-policy/seller.js';
import { hasSellerPlaceholder } from '../../../../../packages/billing-policy/seller-validation.mjs';
import type { LogEvent } from '../../../../../packages/worker-observability/log-event.js';

export const RESEND_AFTER_S = 60 * 60;
export const MAX_SENDS = 3;
export const DEFAULT_DAILY_SEND_CAP = 50;

const MAX_EMAIL = 254;
const MAX_LOCAL = 64;
const PADDED = 2 + MAX_EMAIL;

export interface WaitlistRow {
	email_hash: string;
	email_enc: string | null;
	status: 'pending' | 'confirmed' | 'suppressed';
	created_at: number;
	confirmed_at: number | null;
}

export interface SendClaim {
	email_hash: string;
	email_enc: string;
	token_hash: string;
	now: number;
	dailySendCap: number;
}

export interface WaitlistStore {
	claimSend(claim: SendClaim): Promise<boolean>;
	revokeSendToken(emailHash: string, tokenHash: string): Promise<void>;
	confirmToken(tokenHash: string, now: number): Promise<boolean>;
	purge(now: number): Promise<void>;
	sentSince(since: number): Promise<number>;
}

export interface Deps {
	store: WaitlistStore;
	hmacKey: string;
	encKey: string;
	dailySendCap: number;
	send(to: string, confirmUrl: string): Promise<void>;
	now(): number;
}

export type JoinResult = 'sent' | 'invalid';
export type ConfirmResult = 'confirmed' | 'expired';

const enc = new TextEncoder();

// Never valid in either part: spaces, control and invisible format characters (zero-width, bidi),
// and everything that separates addresses or starts a comment, route or literal in a mail header.
const FORBIDDEN = /[\s\p{Cc}\p{Cf},;:()[\]\\<>"@]/u;
const LOCAL_PART = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function normaliseDomain(input: string): string | null {
	if (FORBIDDEN.test(input) || /[/?#%]/.test(input)) return null;
	let host: string;
	try {
		// WHATWG URL host parsing is IDNA (UTS 46): case, fullwidth forms and Unicode labels all
		// map to one lower-case A-label spelling.
		host = new URL(`http://${input}`).hostname;
	} catch {
		return null;
	}
	const labels = host.split('.');
	if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
	if (/^\d+$/.test(labels.at(-1)!)) return null;
	return host;
}

export function normaliseEmail(input: unknown): string | null {
	if (typeof input !== 'string' || input.length > 4 * MAX_EMAIL) return null;
	const parts = input.trim().split('@');
	if (parts.length !== 2) return null;
	const local = parts[0]!;
	if (local.length > MAX_LOCAL || !LOCAL_PART.test(local)) return null;
	if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
	const domain = normaliseDomain(parts[1]!);
	if (!domain) return null;
	const email = `${local.toLowerCase()}@${domain}`;
	return enc.encode(email).length <= MAX_EMAIL ? email : null;
}

/**
 * Rate-limit key for a client address: an IPv4 address as it is, an IPv6 address by its /64
 * (one customer line usually owns a whole /64, so the full address would be no limit at all).
 */
export function clientKey(ip: string | null): string {
	if (!ip || !/^[0-9a-f:.]+$/i.test(ip)) return 'unknown';
	if (!ip.includes(':')) {
		return /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(ip) &&
			ip.split('.').every((octet) => Number(octet) <= 255)
			? ip
			: 'unknown';
	}
	let host: string;
	try {
		// The URL parser validates IPv6 and canonicalizes any embedded IPv4 address to hextets.
		host = new URL(`http://[${ip}]`).hostname.slice(1, -1);
	} catch {
		return 'unknown';
	}
	const [head, tail] = host.split('::');
	const left = head ? head.split(':') : [];
	const right = tail ? tail.split(':') : [];
	const gap = tail === undefined ? [] : Array<string>(8 - left.length - right.length).fill('0');
	const groups = [...left, ...gap, ...right];
	if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
		const high = Number.parseInt(groups[6]!, 16);
		const low = Number.parseInt(groups[7]!, 16);
		return [high >> 8, high & 255, low >> 8, low & 255].join('.');
	}
	return `${groups.slice(0, 4).join(':')}::/64`;
}

const hex = (buf: ArrayBuffer) =>
	[...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s: string): Uint8Array<ArrayBuffer> => {
	const bin = atob(s);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
};
const b64url = (bytes: Uint8Array) =>
	b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function keyBytes(key: string): Uint8Array<ArrayBuffer> {
	let bytes: Uint8Array<ArrayBuffer>;
	try {
		bytes = fromB64(key);
	} catch {
		throw new Error('waitlist key is not base64');
	}
	if (bytes.length !== 32) throw new Error('waitlist key must be 32 bytes');
	return bytes;
}

export async function emailHash(email: string, hmacKey: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		keyBytes(hmacKey),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	return hex(await crypto.subtle.sign('HMAC', key, enc.encode(email)));
}

export const sha256 = async (s: string) =>
	hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

export async function encryptEmail(
	email: string,
	encKey: string,
	emailHashHex: string
): Promise<string> {
	const key = await crypto.subtle.importKey('raw', keyBytes(encKey), 'AES-GCM', false, ['encrypt']);
	const bytes = enc.encode(email);
	if (bytes.length > MAX_EMAIL) throw new Error('waitlist address is too long');
	const padded = new Uint8Array(PADDED);
	padded[0] = bytes.length >> 8;
	padded[1] = bytes.length & 0xff;
	padded.set(bytes, 2);
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ct = new Uint8Array(
		await crypto.subtle.encrypt(
			{ name: 'AES-GCM', iv, additionalData: enc.encode(emailHashHex) },
			key,
			padded
		)
	);
	const out = new Uint8Array(iv.length + ct.length);
	out.set(iv);
	out.set(ct, iv.length);
	return b64(out);
}

export async function decryptEmail(
	blob: string,
	encKey: string,
	emailHashHex: string
): Promise<string> {
	const key = await crypto.subtle.importKey('raw', keyBytes(encKey), 'AES-GCM', false, ['decrypt']);
	const bytes = fromB64(blob);
	if (bytes.length !== 12 + PADDED + 16) throw new Error('waitlist ciphertext has the wrong size');
	const pt = new Uint8Array(
		await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: enc.encode(emailHashHex) },
			key,
			bytes.slice(12)
		)
	);
	const length = (pt[0]! << 8) | pt[1]!;
	if (length > MAX_EMAIL || pt.slice(2 + length).some((b) => b !== 0))
		throw new Error('waitlist plaintext is malformed');
	return new TextDecoder('utf-8', { fatal: true }).decode(pt.slice(2, 2 + length));
}

export async function join(
	rawEmail: unknown,
	confirmBase: string,
	deps: Deps,
	requestId?: string
): Promise<JoinResult> {
	const email = normaliseEmail(rawEmail);
	if (!email) return 'invalid';
	const now = deps.now();
	await deps.store.purge(now);
	const hash = await emailHash(email, deps.hmacKey);
	const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
	const tokenHash = await sha256(token);
	const claimed = await deps.store.claimSend({
		email_hash: hash,
		email_enc: await encryptEmail(email, deps.encKey, hash),
		token_hash: tokenHash,
		now,
		dailySendCap: deps.dailySendCap
	});
	if (!claimed) {
		if ((await deps.store.sentSince(now - TOKEN_TTL_S)) >= deps.dailySendCap)
			console.warn({ event: 'waitlist_daily_send_cap', requestId } satisfies LogEvent);
		return 'sent';
	}
	const url = new URL(confirmBase);
	url.searchParams.set('token', token);
	try {
		await deps.send(email, url.href);
	} catch (err) {
		// The provider may have accepted the message before failing. Keep this attempt
		// against the send limits and revoke only its own token.
		await deps.store.revokeSendToken(hash, tokenHash);
		throw err;
	}
	return 'sent';
}

export async function confirm(rawToken: unknown, deps: Deps): Promise<ConfirmResult> {
	if (typeof rawToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(rawToken)) return 'expired';
	const done = await deps.store.confirmToken(await sha256(rawToken), deps.now());
	return done ? 'confirmed' : 'expired';
}

interface WriteResult {
	meta: { changes?: number };
}
interface D1Statement {
	bind(...values: unknown[]): D1Statement;
	first<T>(): Promise<T | null>;
	run(): Promise<WriteResult>;
}

export interface D1Like {
	prepare(sql: string): D1Statement;
	batch(statements: D1Statement[]): Promise<WriteResult[]>;
}

export function d1Store(db: D1Like): WaitlistStore {
	return {
		claimSend: async (c) => {
			// D1 executes the batch as a transaction. A new address is stored only if budget is
			// available, and every allowed send reserves its own slot before contacting email.
			const cutoff = c.now - TOKEN_TTL_S;
			const withinBudget = '(SELECT COUNT(*) FROM waitlist_send WHERE sent_at > ?4) < ?5';
			const [, reservation] = await db.batch([
				db
					.prepare(
						`INSERT INTO waitlist (email_hash, email_enc, status, created_at)
						 SELECT ?1, ?2, 'pending', ?3 WHERE ${withinBudget}
						 ON CONFLICT (email_hash) DO NOTHING`
					)
					.bind(c.email_hash, c.email_enc, c.now, cutoff, c.dailySendCap),
				db
					.prepare(
						`INSERT INTO waitlist_send (email_hash, token_hash, sent_at)
						 SELECT email_hash, ?2, ?3 FROM waitlist
						 WHERE email_hash = ?1 AND status = 'pending' AND created_at >= ?6
						   AND ${withinBudget}
						   AND NOT EXISTS (
						     SELECT 1 FROM waitlist_send WHERE email_hash = ?1 AND sent_at > ?7
						   )
						   AND (SELECT COUNT(*) FROM waitlist_send WHERE email_hash = ?1) < ?8`
					)
					.bind(
						c.email_hash,
						c.token_hash,
						c.now,
						cutoff,
						c.dailySendCap,
						c.now + TOKEN_TTL_S - PENDING_RETENTION_S,
						c.now - RESEND_AFTER_S,
						MAX_SENDS
					)
			]);
			return reservation?.meta.changes === 1;
		},
		revokeSendToken: async (emailHash, tokenHash) => {
			await db
				.prepare(
					`UPDATE waitlist_send SET token_hash = NULL
					 WHERE token_hash = ?1 AND email_hash = ?2`
				)
				.bind(tokenHash, emailHash)
				.run();
		},
		confirmToken: async (tokenHash, now) => {
			const res = await db
				.prepare(
					`UPDATE waitlist SET status = 'confirmed', confirmed_at = ?1
					 WHERE status = 'pending' AND email_hash = (
					   SELECT email_hash FROM waitlist_send WHERE token_hash = ?2 AND sent_at >= ?3
					 )`
				)
				.bind(now, tokenHash, now - TOKEN_TTL_S)
				.run();
			return (res.meta.changes ?? 0) > 0;
		},
		purge: (now) => purgeExpired(db, now),
		sentSince: async (since) => {
			const row = await db
				.prepare('SELECT COUNT(*) AS n FROM waitlist_send WHERE sent_at > ?')
				.bind(since)
				.first<{ n: number }>();
			return row?.n ?? 0;
		}
	};
}

type EmailPurpose =
	| { kind: 'service' }
	| { kind: 'marketing'; sellerAddress: string | undefined; unsubscribeUrl: string };

export function withWaitlistEmailFooter(body: string, purpose: EmailPurpose): string {
	if (purpose.kind === 'service') return `${body}\n\n${operator} · ${supportEmail}`;
	const address = purpose.sellerAddress?.trim();
	if (!address || /[\p{Cc}{}[\]<>]/u.test(address) || hasSellerPlaceholder(address)) {
		throw new Error('Invalid marketing email setting SELLER_ADDRESS');
	}
	const link = URL.parse(purpose.unsubscribeUrl);
	if (link?.protocol !== 'https:' || link.username || link.password) {
		throw new Error('Marketing email requires an HTTPS unsubscribe link');
	}
	return `${body}\n\n${sellerLegalName}, ${address}\nUnsubscribe: ${link.href}`;
}

export function confirmationEmail(confirmUrl: string) {
	return {
		subject: 'Confirm your place on the Kofra early access list',
		text: withWaitlistEmailFooter(
			[
				'Hello,',
				'',
				'Someone, hopefully you, asked to join the Kofra early access list with this address.',
				'To confirm, open this link within 24 hours and press the Confirm button:',
				'',
				confirmUrl,
				'',
				'If this was not you, ignore this email. Unconfirmed addresses are deleted after 7 days.'
			].join('\n'),
			{ kind: 'service' }
		)
	};
}

export async function readWaitlistForm(
	request: Request,
	maxBytes: number
): Promise<FormData | null> {
	const length = request.headers.get('content-length');
	if (!length || !/^[0-9]+$/.test(length) || Number(length) > maxBytes) return null;
	return request.formData().catch(() => null);
}

export async function verifyTurnstile(
	token: unknown,
	opts: { secret: string; ip: string | null; hostname: string; fetch?: typeof fetch }
): Promise<boolean> {
	if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;
	const body = new FormData();
	body.set('secret', opts.secret);
	body.set('response', token);
	if (opts.ip) body.set('remoteip', opts.ip);
	try {
		const res = await (opts.fetch ?? fetch)(
			'https://challenges.cloudflare.com/turnstile/v0/siteverify',
			{ method: 'POST', body, signal: AbortSignal.timeout(5000) }
		);
		if (!res.ok) return false;
		const out = (await res.json()) as { success?: boolean; hostname?: string; action?: string };
		return out.success === true && out.hostname === opts.hostname && out.action === 'waitlist';
	} catch {
		return false;
	}
}
