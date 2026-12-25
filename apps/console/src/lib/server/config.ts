import { parseEmails } from './access.js';
import { fakeAccount } from './account/fake.js';
import { readSelfServe, type SelfServe } from './self-serve.js';

export interface BillingConfig {
	enabled: boolean;
	reason: string | null;
	secretKey: string | null;
	priceId: string | null;
	portalCustomer: string | null;
}

export interface Upstream {
	fetch(request: Request): Promise<Response>;
	fetchWithTimeout?(request: Request, timeoutMs: number): Promise<Response>;
}

export interface Tenant0Config {
	access: { teamDomain: string; aud: string; allowedEmails: string[] };
	storage: {
		upstream: Upstream;
		origin: string | null;
		host: string;
		region: string;
		keyId: string;
		secret: string;
		adminToken: string;
	};
	workspaceName: string;
	protectedBuckets: string[];
	devAuth: boolean;
}

export interface ConsoleConfig {
	mode: 'demo' | 'tenant0' | 'live' | 'live-fake' | 'unconfigured';
	problem: string | null;
	billing: BillingConfig;
	liveBilling?: boolean;
	selfServe?: SelfServe;
	tenant0: Tenant0Config | null;
	account: Upstream | null;
	api: Upstream | null;
	/** Reaches the storage links the API signs. Without it the console opens but moves no files. */
	outbound: Upstream | null;
	assertionKey: Uint8Array | null;
}

type Env = Record<string, unknown>;
const str = (env: Env, name: string): string | null => {
	const v = env[name];
	return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
};

export const isTestKey = (key: string) => /^(sk|rk)_test_[A-Za-z0-9]{10,}$/.test(key);

export const ALWAYS_PROTECTED = 'files';

const TEAM_DOMAIN = /^[a-z0-9][a-z0-9-]{0,62}\.cloudflareaccess\.com$/;
const AUD = /^[0-9a-f]{64}$/;
const HOST =
	/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*(:[0-9]{1,5})?$/;
const KEY_ID = /^[A-Z0-9]{16,128}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const LOOPBACK_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):[0-9]{1,5}$/;

function readBilling(env: Env, allowed: boolean): BillingConfig {
	const flag = str(env, 'BILLING');
	const secretKey = str(env, 'STRIPE_SECRET_KEY');
	const priceId = str(env, 'STRIPE_PRICE_ID');
	let reason: string | null = null;
	if (!allowed || flag !== 'test') reason = 'Billing is not connected yet.';
	else if (!secretKey) reason = 'Billing is switched on but has no payment key.';
	else if (!isTestKey(secretKey)) reason = 'Billing accepts test-mode keys only.';
	else if (!priceId) reason = 'Billing is switched on but has no plan price.';
	return {
		enabled: reason === null,
		reason,
		secretKey: reason === null ? secretKey : null,
		priceId,
		portalCustomer: str(env, 'STRIPE_PORTAL_CUSTOMER')
	};
}

const isUpstream = (v: unknown): v is Upstream =>
	typeof v === 'object' && v !== null && typeof (v as Upstream).fetch === 'function';

export function readTenant0(env: Env): Tenant0Config | string {
	const teamDomain = str(env, 'ACCESS_TEAM_DOMAIN');
	if (!teamDomain || !TEAM_DOMAIN.test(teamDomain)) return 'ACCESS_TEAM_DOMAIN';
	const aud = str(env, 'ACCESS_AUD');
	if (!aud || !AUD.test(aud)) return 'ACCESS_AUD';
	const allowedEmails = parseEmails(str(env, 'ALLOWED_EMAILS'));
	if (allowedEmails.length === 0 || allowedEmails.some((e) => !/^[^\s@,]+@[^\s@,]+$/.test(e)))
		return 'ALLOWED_EMAILS';

	const binding = env.STORAGE;
	const origin = str(env, 'STORAGE_ORIGIN');
	let upstream: Upstream;
	if (binding !== undefined && binding !== null) {
		if (!isUpstream(binding)) return 'STORAGE';
		if (origin) return 'STORAGE_ORIGIN';
		upstream = binding;
	} else {
		if (!origin || !LOOPBACK_ORIGIN.test(origin)) return 'STORAGE';
		upstream = { fetch: (request) => fetch(request) };
	}
	const host = str(env, 'STORAGE_HOST')?.toLowerCase() ?? null;
	if (!host || !HOST.test(host)) return 'STORAGE_HOST';
	const region = str(env, 'STORAGE_REGION') ?? 'auto';
	if (!/^[a-z0-9-]{1,32}$/.test(region)) return 'STORAGE_REGION';
	const keyId = str(env, 'STORAGE_KEY_ID');
	if (!keyId || !KEY_ID.test(keyId)) return 'STORAGE_KEY_ID';
	const secret = str(env, 'STORAGE_SECRET');
	if (!secret || secret.length < 16) return 'STORAGE_SECRET';
	const adminToken = str(env, 'STORAGE_ADMIN_TOKEN');
	if (!adminToken || adminToken.length < 16) return 'STORAGE_ADMIN_TOKEN';

	const extra = (str(env, 'PROTECTED_BUCKETS') ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	if (extra.some((b) => !BUCKET.test(b))) return 'PROTECTED_BUCKETS';
	const name = str(env, 'WORKSPACE_NAME') ?? 'Your workspace';
	if (name.length > 64) return 'WORKSPACE_NAME';

	return {
		access: { teamDomain, aud, allowedEmails },
		storage: { upstream, origin, host, region, keyId, secret, adminToken },
		workspaceName: name,
		protectedBuckets: [...new Set([ALWAYS_PROTECTED, ...extra])],
		devAuth: str(env, 'DEV_AUTH') === 'local'
	};
}

const none = { account: null, api: null, outbound: null, assertionKey: null } as const;

export function readConfig(env: Env): ConsoleConfig {
	const legacy = str(env, 'CONSOLE_MODE');
	const chosen = str(env, 'CONSOLE_DATA');
	if (legacy !== null && chosen !== null && legacy !== chosen)
		return {
			mode: 'unconfigured',
			problem: 'CONSOLE_MODE',
			billing: readBilling(env, true),
			tenant0: null,
			...none
		};
	const data = chosen ?? (legacy === 'demo' ? 'demo' : null);
	if (data === 'demo')
		return { mode: 'demo', problem: null, billing: readBilling(env, true), tenant0: null, ...none };
	if (data === 'live-fake')
		return {
			mode: 'live-fake',
			problem: null,
			billing: readBilling(env, true),
			tenant0: null,
			...none,
			account: fakeAccount
		};
	if (data === 'live') {
		const billing = readBilling(env, false);
		const key = env.ASSERTION_KEY;
		const problem = !isUpstream(env.ACCOUNT)
			? 'ACCOUNT'
			: !isUpstream(env.API)
				? 'API'
				: typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)
					? 'ASSERTION_KEY'
					: null;
		if (problem) return { mode: 'unconfigured', problem, billing, tenant0: null, ...none };
		return {
			mode: 'live',
			problem: null,
			liveBilling: env.BILLING_ENABLED === 'true',
			selfServe: readSelfServe(env),
			billing,
			tenant0: null,
			account: env.ACCOUNT as Upstream,
			api: env.API as Upstream,
			outbound: isUpstream(env.OUTBOUND) ? env.OUTBOUND : null,
			assertionKey: Uint8Array.from((key as string).match(/../g)!, (p) => Number.parseInt(p, 16))
		};
	}
	if (data !== 'tenant0')
		return {
			mode: 'unconfigured',
			problem: 'CONSOLE_DATA',
			billing: readBilling(env, true),
			tenant0: null,
			...none
		};
	const off = readBilling(env, false);
	const t = readTenant0(env);
	if (typeof t === 'string')
		return { mode: 'unconfigured', problem: t, billing: off, tenant0: null, ...none };
	return { mode: 'tenant0', problem: null, billing: off, tenant0: t, ...none };
}
