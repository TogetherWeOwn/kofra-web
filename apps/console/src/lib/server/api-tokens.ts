import { KofraError } from '@kofra/api';
import { responseReference, supportReference } from './support-reference.js';
import { error, type RequestEvent } from '@sveltejs/kit';

export interface ApiToken {
	id: string;
	name: string;
	scopes: string[];
	buckets: string[] | null;
	allowed_ips: string[] | null;
	agent: boolean;
	created_by: string;
	created_at: string;
	expires_at: string | null;
	last_used_at: string | null;
}

/** The API's TokenLifetimeDays: the longest lifetime is 1,000 days, and no token is unlimited. */
export type TokenLifetimeDays = 30 | 90 | 365 | 1000;

export interface ApiTokenCreate {
	name: string;
	scopes: string[];
	buckets?: string[];
	allowed_ips?: string[];
	expires_in_days: TokenLifetimeDays;
	agent?: boolean;
}

export type ApiTokenCreated = ApiToken & { token: string | null };

export interface TokensPort {
	list(): Promise<ApiToken[]>;
	creationKey(): string;
	create(input: ApiTokenCreate, key?: string): Promise<ApiTokenCreated>;
	roll(id: string): Promise<ApiTokenCreated>;
	revoke(id: string): Promise<void>;
}

interface SampleList {
	tokens: Map<string, ApiToken>;
	creations: Map<string, { body: string; result: ApiTokenCreated }>;
}

const lists = new Map<string, SampleList>();
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function randomBase62(length: number) {
	let result = '';
	while (result.length < length) {
		for (const byte of crypto.getRandomValues(new Uint8Array(length - result.length))) {
			if (byte < 248) result += alphabet[byte % 62];
		}
	}
	return result;
}

const COOKIE = 'kofra_token_visitor';
const MAX_VISITORS = 1000;

function visitorOf(cookies: RequestEvent['cookies']) {
	const v = cookies.get(COOKIE);
	return v && /^[a-zA-Z0-9]{32}$/.test(v) ? v : null;
}

export function resetSampleTokens({ cookies, url }: RequestEvent) {
	const visitor = visitorOf(cookies);
	if (visitor) lists.delete(visitor);
	cookies.delete(COOKIE, {
		path: '/',
		secure: url.protocol === 'https:',
		httpOnly: true,
		sameSite: 'lax'
	});
}

const MAX_PAGES = 50;

export function liveTokensPort(apiFetch: NonNullable<App.Locals['apiFetch']>): TokensPort {
	const tokenPath = (id: string) => {
		if (!/^tok_[A-Za-z0-9]+$/.test(id))
			error(404, { message: 'That token is no longer available.' });
		return `/v1/tokens/${id}`;
	};
	const call = async (method: string, path: string, body?: unknown, key?: string) => {
		const headers = new Headers();
		if (body !== undefined) headers.set('Content-Type', 'application/json');
		if (key) headers.set('Idempotency-Key', key);
		const r = await apiFetch(path, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		if (r.status === 204) return null;
		const data: unknown = await r.json().catch(() => null);
		if (!r.ok) {
			const p = (data ?? {}) as Record<string, unknown>;
			throw new KofraError({
				type: typeof p.type === 'string' ? p.type : 'about:blank',
				status: r.status,
				code: typeof p.code === 'string' ? p.code : 'internal_error',
				title: typeof p.title === 'string' ? p.title : 'Error',
				detail: typeof p.detail === 'string' ? p.detail : 'The request was refused.',
				hint: typeof p.hint === 'string' ? p.hint : '',
				docs_url: typeof p.docs_url === 'string' ? p.docs_url : '',
				request_id:
					responseReference(r.headers) ??
					supportReference(p.request_id) ??
					supportReference(r.headers.get('Kofra-Request-Id')) ??
					'',
				retryable: p.retryable === true
			});
		}
		return data;
	};
	return {
		async list() {
			const all: ApiToken[] = [];
			let cursor: string | null = null;
			for (let i = 0; i < MAX_PAGES; i++) {
				const q = new URLSearchParams({ limit: '100' });
				if (cursor) q.set('cursor', cursor);
				const page = (await call('GET', `/v1/tokens?${q}`)) as {
					data: ApiToken[];
					next_cursor: string | null;
				};
				all.push(...page.data);
				cursor = page.next_cursor;
				if (!cursor) return all;
			}
			throw new Error('More API tokens than one page can list.');
		},
		creationKey: () => crypto.randomUUID(),
		async create(input, key = crypto.randomUUID()) {
			return (await call('POST', '/v1/tokens', input, key)) as ApiTokenCreated;
		},
		async roll(id) {
			return (await call(
				'POST',
				`${tokenPath(id)}/roll`,
				undefined,
				crypto.randomUUID()
			)) as ApiTokenCreated;
		},
		async revoke(id) {
			await call('DELETE', tokenPath(id));
		}
	};
}

export function tokensPort({ locals, cookies, url }: RequestEvent): TokensPort {
	if (locals.mode === 'live' && locals.apiFetch) return liveTokensPort(locals.apiFetch);
	if (locals.mode !== 'demo' && locals.mode !== 'live-fake')
		error(503, { message: 'API tokens are not available yet.' });

	const creator = locals.me?.user.id ?? 'demo';
	const prefix = `${creator}/${locals.member?.id ?? ''}/`;
	const existing = () => {
		const visitor = visitorOf(cookies);
		return visitor ? lists.get(visitor) : undefined;
	};
	const writable = () => {
		let visitor = visitorOf(cookies);
		if (!visitor || !lists.has(visitor)) {
			visitor = randomBase62(32);
			cookies.set(COOKIE, visitor, {
				path: '/',
				httpOnly: true,
				secure: url.protocol === 'https:',
				sameSite: 'lax'
			});
			if (lists.size >= MAX_VISITORS) lists.delete(lists.keys().next().value!);
			lists.set(visitor, { tokens: new Map(), creations: new Map() });
		}
		return lists.get(visitor)!;
	};
	return {
		async list() {
			return Array.from(existing()?.tokens ?? [])
				.filter(([key]) => key.startsWith(prefix))
				.map(([, token]) => token);
		},
		creationKey() {
			// Both native submissions need the same visitor cookie, even for the first token.
			writable();
			return crypto.randomUUID();
		},
		async create(input, key = crypto.randomUUID()) {
			const { tokens, creations } = writable();
			// The API binds a key to its first request for 24 hours.
			const cutoff = Date.now() - 86_400_000;
			for (const [creationKey, { result }] of creations) {
				if (Date.parse(result.created_at) > cutoff) break;
				creations.delete(creationKey);
			}
			const body = JSON.stringify(input);
			const previous = creations.get(prefix + key);
			if (previous) {
				if (previous.body !== body) error(422, 'Open a new form to create a different token.');
				if (!tokens.has(prefix + previous.result.id))
					error(404, 'That token is no longer available.');
				return previous.result;
			}
			const id = randomBase62(26);
			const created: ApiToken = {
				id,
				name: input.name,
				scopes: input.scopes,
				buckets: input.buckets ?? null,
				allowed_ips: input.allowed_ips ?? null,
				agent: input.agent ?? false,
				created_by: creator,
				created_at: new Date().toISOString(),
				expires_at: new Date(Date.now() + input.expires_in_days * 86_400_000).toISOString(),
				last_used_at: null
			};
			tokens.set(prefix + id, created);
			const result = { ...created, token: `kofra_tok_${id}_${randomBase62(46)}` };
			creations.set(prefix + key, { body, result });
			return result;
		},
		async revoke(id) {
			if (!existing()?.tokens.delete(prefix + id))
				error(404, { message: 'That token is no longer available.' });
		},
		async roll(id) {
			const list = existing()?.tokens;
			const old = list?.get(prefix + id);
			if (!list || !old || (old.expires_at && Date.parse(old.expires_at) <= Date.now()))
				error(404, { message: 'That token is no longer available.' });
			const replacement = {
				...old,
				id: randomBase62(26),
				created_at: new Date().toISOString(),
				last_used_at: null
			};
			list.delete(prefix + id);
			list.set(prefix + replacement.id, replacement);
			return { ...replacement, token: `kofra_tok_${replacement.id}_${randomBase62(46)}` };
		}
	};
}
