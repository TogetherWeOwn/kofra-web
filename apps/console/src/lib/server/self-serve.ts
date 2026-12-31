import type { Cookies } from '@sveltejs/kit';

export interface SelfServe {
	on: boolean;
	turnstileSiteKey: string | null;
	webdavEndpoint: string | null;
}

const text = (env: Record<string, unknown>, name: string) => {
	const v = env[name];
	return typeof v === 'string' ? v.trim() : '';
};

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

export const openSignup = (s: SelfServe | undefined) =>
	s?.on === true && Boolean(s.turnstileSiteKey);

export const PLAN_COOKIE = '__Host-kofra_plan';
const planCookie = {
	httpOnly: true,
	secure: true,
	sameSite: 'lax',
	path: '/',
	maxAge: 86_400
} as const;

export const planId = (v: unknown): string | null =>
	typeof v === 'string' && /^[a-z0-9_-]{1,40}$/.test(v) ? v : null;

export const START_COOKIE = '__Host-kofra_start';

export const markStart = (cookies: Cookies) => cookies.set(START_COOKIE, '1', planCookie);

export const startMarked = (cookies: Cookies) => cookies.get(START_COOKIE) === '1';

export const firstUploadKey = (workspace: string, bucket: string) =>
	`first-upload:${workspace}:${bucket}`;

export const setPlan = (cookies: Cookies, plan: string) =>
	cookies.set(PLAN_COOKIE, plan, planCookie);

export const chosenPlan = (cookies: Cookies) => planId(cookies.get(PLAN_COOKIE));

export const defaultWorkspaceName = (name: string) =>
	`${name.trim().split(/\s+/)[0] || 'My'}'s workspace`;

const EU = new Set(
	'AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK'.split(' ')
);

export function taxRegion(country: string | null | undefined): 'EU' | 'UK' | 'other' {
	if (country === 'GB') return 'UK';
	return country && EU.has(country) ? 'EU' : 'other';
}

export const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

async function workspaceHash(workspace: string) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(workspace));
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function firstBucketName(workspace: string): Promise<string> {
	const hex = (await workspaceHash(workspace)).slice(0, 16);
	return `files-${(BigInt(`0x${hex}`) % 36n ** 6n).toString(36).padStart(6, '0')}`;
}

// Separate names let two workspaces recover independently, even in different tabs.
const bucketCookie = async (workspace: string) =>
	`__Host-kofra_bucket_${await workspaceHash(workspace)}`;
const bucketMaxAge = 30 * 60;

export async function setBucketHint(cookies: Cookies, workspace: string, bucket: string | null) {
	const name = await bucketCookie(workspace);
	if (bucket === null) {
		if (cookies.get(name)) cookies.delete(name, { path: '/', secure: true });
	} else if (BUCKET_NAME.test(bucket)) {
		cookies.set(name, `${Date.now()}:${bucket}`, { ...planCookie, maxAge: bucketMaxAge });
	}
}

export async function bucketHint(cookies: Cookies, workspace: string) {
	const saved = cookies.get(await bucketCookie(workspace));
	if (!saved) return null;
	const [time, bucket, extra] = saved.split(':');
	if (!time || !/^\d+$/.test(time) || extra !== undefined) return null;
	if (!bucket || !BUCKET_NAME.test(bucket)) return null;
	const age = Date.now() - Number(time);
	return age >= 0 && age < bucketMaxAge * 1000 ? bucket : null;
}
