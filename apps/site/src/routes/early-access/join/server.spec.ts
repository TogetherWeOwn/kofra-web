import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from './+server';

const workers = vi.hoisted(() => ({ env: {}, waitUntil: vi.fn() }));
vi.mock('cloudflare:workers', () => workers);

const key = (fill: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(fill)));
const unanswered = () => new Promise<never>(() => {});
const statement = { bind: () => statement, first: unanswered, run: unanswered };
const db = { prepare: vi.fn(() => statement), batch: unanswered };
let verified: boolean;

beforeEach(() => {
	verified = true;
	workers.waitUntil.mockClear();
	db.prepare.mockClear();
	workers.env = {
		WAITLIST_ENABLED: 'true',
		WAITLIST_FROM: 'early-access@kofra.example',
		TURNSTILE_SITE_KEY: 'site-key',
		TURNSTILE_SECRET_KEY: 'turnstile-secret',
		WAITLIST_HMAC_KEY: key(1),
		WAITLIST_ENC_KEY: key(2),
		WAITLIST_DB: db,
		EMAIL: { send: unanswered },
		WAITLIST_RATE: { limit: async () => ({ success: true }) }
	};
	vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
		Response.json({ success: verified, hostname: 'kofra.example', action: 'waitlist' })
	);
});

const post = () => {
	const body = new URLSearchParams({ email: 'a@example.com', 'cf-turnstile-response': 'tok' });
	return POST({
		request: new Request('https://kofra.example/early-access/join', {
			method: 'POST',
			headers: { 'content-length': String(body.toString().length) },
			body
		}),
		url: new URL('https://kofra.example/early-access/join')
	} as unknown as Parameters<typeof POST>[0]).catch((thrown: unknown) => thrown);
};

it('answers before the address is stored or emailed, so neither shows in the response', async () => {
	expect(await post()).toMatchObject({ status: 303, location: '/early-access/sent' });
	expect(db.prepare).toHaveBeenCalled();
	expect(workers.waitUntil).toHaveBeenCalledOnce();
});

it('does no work for a request Turnstile did not verify', async () => {
	verified = false;
	expect(await post()).toMatchObject({ status: 303, location: '/early-access/try-again' });
	expect(db.prepare).not.toHaveBeenCalled();
	expect(workers.waitUntil).not.toHaveBeenCalled();
});
