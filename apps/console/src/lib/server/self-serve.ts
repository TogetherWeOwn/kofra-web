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

const bucketMaxAge = 30 * 60;

// A completed setup drops its ID. A blocked response still in flight can then only
// write to the old setup, even when completion saw no hint to delete.
export async function bucketRecovery(cookies: Cookies, workspace: string, submitted = Date.now()) {
	const hash = await workspaceHash(workspace);
	const setup = `__Host-kofra_setup_${hash}`;
	const id = cookies.get(setup)?.match(/^[0-9a-f-]{36}$/)?.[0];
	const prefix = `__Host-kofra_bucket_${hash}`;
	const scope = id ? `${prefix}_${id}` : prefix;
	const now = Date.now();
	const entries = cookies
		.getAll()
		.filter(({ name }) => name === prefix || name.startsWith(`${prefix}_`));
	let latest = -1;
	let selected: string | undefined;
	let bucket: string | null = null;
	for (const { name, value } of entries) {
		const [time, choice, extra] = value.split(':');
		if (!time || !/^\d+$/.test(time) || extra !== undefined) continue;
		// A choice made before the first GET can still be waiting for recovery.
		if (name !== prefix && name !== `${prefix}_${time}` && name !== `${scope}_${time}`) continue;
		const age = now - Number(time);
		if (age < 0 || age >= bucketMaxAge * 1000 || Number(time) <= latest) continue;
		if (!choice || !BUCKET_NAME.test(choice)) continue;
		latest = Number(time);
		selected = name;
		bucket = choice;
	}

	const discard = (keep?: string) => {
		for (const { name } of entries) {
			if (name !== keep) cookies.delete(name, { path: '/', secure: true });
		}
	};
	return {
		bucket,
		begin() {
			discard(selected);
			if (!id) cookies.set(setup, crypto.randomUUID(), planCookie);
		},
		// Order submissions before awaiting billing. Only discard entries this request saw.
		save(choice: string) {
			if (!BUCKET_NAME.test(choice)) return;
			discard();
			cookies.set(`${scope}_${submitted}`, `${submitted}:${choice}`, {
				...planCookie,
				maxAge: bucketMaxAge
			});
		},
		clear() {
			discard();
			if (id) cookies.delete(setup, { path: '/', secure: true });
		}
	};
}
