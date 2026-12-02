// Self-serve sign-up: the path from a plan on the pricing page to a stored first file
// (sign-up, /start, Stripe Checkout, a bucket and key, the first upload). Off unless the
// Worker has SELF_SERVE=on, and only in live mode; while off, every page behaves as before.
import type { Cookies } from '@sveltejs/kit';

export interface SelfServe {
	/** The self-serve path is open (SELF_SERVE=on). */
	on: boolean;
	/** Cloudflare Turnstile site key (public) for open sign-up; null shows no challenge. */
	turnstileSiteKey: string | null;
	/** WebDAV endpoint for the first-upload commands; null hides WebDAV. */
	webdavEndpoint: string | null;
}

const text = (env: Record<string, unknown>, name: string) => {
	const v = env[name];
	return typeof v === 'string' ? v.trim() : '';
};

/** Reads the self-serve settings. Anything malformed reads as off or absent, never as on. */
export function readSelfServe(env: Record<string, unknown>): SelfServe {
	const key = text(env, 'TURNSTILE_SITE_KEY');
	const dav = text(env, 'WEBDAV_ENDPOINT');
	let webdavEndpoint: string | null = null;
	if (dav) {
		try {
			const u = new URL(dav);
			if (u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash)
				webdavEndpoint = u.origin + u.pathname.replace(/\/+$/, '');
		} catch {
			webdavEndpoint = null;
		}
	}
	return {
		on: text(env, 'SELF_SERVE') === 'on',
		turnstileSiteKey: /^[0-9A-Za-z_-]{10,100}$/.test(key) ? key : null,
		webdavEndpoint
	};
}

/* ---------------- The chosen plan, carried from sign-up to /start ---------------- */

export const PLAN_COOKIE = '__Host-kofra_plan';
const planCookie = {
	httpOnly: true,
	secure: true,
	sameSite: 'lax',
	path: '/',
	maxAge: 86_400
} as const;

/** A plan id as the catalogue writes it, or null. The API checks it against the catalogue. */
export const planId = (v: unknown): string | null =>
	typeof v === 'string' && /^[a-z0-9_-]{1,40}$/.test(v) ? v : null;

/**
 * Set when /start opens Checkout, so Stripe's return to /billing comes back to /start
 * (the plan cookie alone is not enough: someone may choose the plan on /start itself).
 */
export const START_COOKIE = '__Host-kofra_start';

export const markStart = (cookies: Cookies) => cookies.set(START_COOKIE, '1', planCookie);

export const startMarked = (cookies: Cookies) => cookies.get(START_COOKIE) === '1';

/**
 * The bucket name /start is about to create, kept before anything is created: if the answer
 * is lost (a closed tab, a dropped connection), the next visit reuses the same name, so the
 * same bucket and key requests are replayed instead of new ones made.
 */
export const FIRST_BUCKET_COOKIE = '__Host-kofra_first_bucket';

export const keepFirstBucket = (cookies: Cookies, bucket: string) =>
	cookies.set(FIRST_BUCKET_COOKIE, bucket, planCookie);

export function firstBucket(cookies: Cookies): string | null {
	const v = cookies.get(FIRST_BUCKET_COOKIE);
	return v && BUCKET_NAME.test(v) ? v : null;
}

/**
 * The idempotency key for the first-upload key of `bucket`: a second click or a reload
 * replays the first answer (without the secret) instead of creating another key.
 */
export const firstUploadKey = (workspace: string, bucket: string, attempt = 1) =>
	`first-upload:${workspace}:${bucket}${attempt > 1 ? `:${attempt}` : ''}`;

export const setPlan = (cookies: Cookies, plan: string) =>
	cookies.set(PLAN_COOKIE, plan, planCookie);

export const chosenPlan = (cookies: Cookies) => planId(cookies.get(PLAN_COOKIE));

/**
 * An operator-invited test account's address (the API's test mark). Only these are signed in
 * right after sign-up: the API confirms them at creation, and nobody else can create one.
 */
export const isFixtureAddress = (email: string) =>
	/^[^@\s]+@fixtures\.kofra\.invalid$/i.test(email.trim());

/** The workspace name the welcome page suggests: "Ada's workspace". */
export const defaultWorkspaceName = (name: string) =>
	`${name.trim().split(/\s+/)[0] || 'My'}'s workspace`;

/* ---------------- Checkout defaults ---------------- */

const EU = new Set(
	'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ')
);

/** The billing region to preselect from the visitor's country; the visitor can change it. */
export function taxRegion(country: string | null | undefined): 'EU' | 'UK' | 'other' {
	if (country === 'GB') return 'UK';
	return country && EU.has(country) ? 'EU' : 'other';
}

export const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/** A name for the first bucket, such as "files-k3v9qa". */
export function suggestBucket(random: (n: number) => Uint8Array = randomBytes): string {
	const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
	return `files-${Array.from(random(6), (b) => alphabet[b % alphabet.length]).join('')}`;
}

function randomBytes(n: number) {
	return crypto.getRandomValues(new Uint8Array(n));
}
