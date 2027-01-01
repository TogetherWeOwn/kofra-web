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
const bucketRevision = /^\d{16}_[0-9a-f-]{36}_\d{12}$/;
let bucketWriter: string | undefined;
let bucketSequence = 0;

// Capture the order before doing any asynchronous work. The writer ID keeps
// equal timestamps from different Worker instances distinct and sortable.
export function bucketSubmission() {
	const time = Date.now();
	bucketWriter ??= crypto.randomUUID();
	const sequence = String(++bucketSequence).padStart(12, '0');
	const revision = `${String(time).padStart(16, '0')}_${bucketWriter}_${sequence}`;
	return { time, revision };
}

export async function bucketRecovery(cookies: Cookies, workspace: string) {
	const prefix = `__Host-kofra_bucket_${await workspaceHash(workspace)}_`;
	const now = Date.now();
	const entries = cookies.getAll().filter(({ name }) => name.startsWith(prefix));
	let latest = '';
	let bucket: string | null = null;
	for (const { name, value } of entries) {
		const revision = name.slice(prefix.length);
		if (!bucketRevision.test(revision) || revision <= latest) continue;
		const time = Number(revision.slice(0, 16));
		const age = now - time;
		if (age < 0 || age >= bucketMaxAge * 1000 || !value.startsWith(`${time}:`)) continue;
		const choice = value.slice(String(time).length + 1);
		if (choice !== '' && !BUCKET_NAME.test(choice)) continue;
		latest = revision;
		bucket = choice || null;
	}

	const discard = (keep?: string) => {
		for (const { name } of entries) {
			if (name !== keep) cookies.delete(name, { path: '/', secure: true });
		}
	};
	const record = ({ time, revision }: ReturnType<typeof bucketSubmission>, choice: string) => {
		if (revision <= latest) return;
		discard();
		cookies.set(`${prefix}${revision}`, `${time}:${choice}`, {
			...planCookie,
			maxAge: bucketMaxAge
		});
	};
	return {
		bucket,
		prune() {
			discard(`${prefix}${latest}`);
		},
		save(submitted: ReturnType<typeof bucketSubmission>, choice: string) {
			if (BUCKET_NAME.test(choice)) record(submitted, choice);
		},
		// An empty choice supersedes earlier replies, even if they arrive after success.
		complete(submitted: ReturnType<typeof bucketSubmission>) {
			record(submitted, '');
		}
	};
}
