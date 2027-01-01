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
const bucketRevision = /^(\d{16})_([01])_(?:([a-f0-9]{32})_)?(\d{12})_([a-z0-9-]{3,63})?$/;
let bucketWorker: string | undefined;
let bucketSequence = 0;

export function bucketSubmission() {
	return {
		time: Date.now(),
		worker: (bucketWorker ??= crypto.randomUUID().replaceAll('-', '')),
		sequence: ++bucketSequence
	};
}

type BucketRevision = {
	name: string;
	time: number;
	worker?: string;
	sequence: number;
	choice: string;
};

function compareBucketRevisions(a: BucketRevision, b: BucketRevision) {
	// At equal timestamps, a completion wins. Counters only order replies from the same Worker.
	return (
		a.time - b.time ||
		Number(!a.choice) - Number(!b.choice) ||
		(a.worker && a.worker === b.worker ? a.sequence - b.sequence : 0)
	);
}

export async function bucketRecovery(cookies: Cookies, workspace: string) {
	const prefix = `__Host-kofra_bucket_${await workspaceHash(workspace)}_`;
	const now = Date.now();
	const entries = cookies.getAll().filter(({ name }) => name.startsWith(prefix));
	let latest: BucketRevision[] = [];
	for (const { name, value } of entries) {
		const match = bucketRevision.exec(name.slice(prefix.length));
		if (!match) continue;
		const [, timestamp, kind, worker, sequence, choice = ''] = match;
		const time = Number(timestamp);
		const age = now - time;
		if (age < 0 || age >= bucketMaxAge * 1000 || value !== `${time}:${choice}`) continue;
		if (kind === '0' ? !BUCKET_NAME.test(choice) : choice !== '') continue;
		const revision = { name, time, worker, sequence: Number(sequence), choice };
		if (latest.some((current) => compareBucketRevisions(revision, current) < 0)) continue;
		latest = latest.filter((current) => compareBucketRevisions(revision, current) === 0);
		latest.push(revision);
	}

	const discard = (keep: BucketRevision[]) => {
		const names = new Set(keep.map(({ name }) => name));
		for (const { name } of entries) {
			if (!names.has(name)) cookies.delete(name, { path: '/', secure: true });
		}
	};
	const record = (
		{ time, worker, sequence }: ReturnType<typeof bucketSubmission>,
		choice: string
	) => {
		const name = `${prefix}${String(time).padStart(16, '0')}_${choice ? '0' : '1'}_${worker}_${String(sequence).padStart(12, '0')}_${choice}`;
		const revision = { name, time, worker, sequence, choice };
		if (
			latest.some(
				(current) => current.name === name || compareBucketRevisions(revision, current) < 0
			)
		)
			return;
		discard(latest.filter((current) => compareBucketRevisions(revision, current) === 0));
		cookies.set(name, `${time}:${choice}`, {
			...planCookie,
			maxAge: bucketMaxAge
		});
	};
	const recoveredChoice = latest[0]?.choice;
	const recoveredBucket =
		recoveredChoice && latest.every((revision) => revision.choice === recoveredChoice)
			? recoveredChoice
			: null;
	return {
		bucket: recoveredBucket,
		time: recoveredBucket ? latest[0]!.time : null,
		prune() {
			// Keep conflicting replies together so another load reaches the same result.
			discard(latest);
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
