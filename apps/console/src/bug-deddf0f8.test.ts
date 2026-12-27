import type { RequestEvent } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccountClient } from '#lib/server/account/client.js';
import { createFakeAccount } from '#lib/server/account/fake.js';
import { SESSION_COOKIE } from '#lib/server/account/session.js';
import { readConfig } from '#lib/server/config.js';
import { makeHandle } from '#lib/server/handle.js';
import { load as list } from './routes/(app)/tokens/+page.server.js';
import { actions, load } from './routes/(app)/tokens/new/+page.server.js';
import Page from './routes/(app)/tokens/new/+page.svelte';
import type { PageProps, PageServerLoadEvent } from './routes/(app)/tokens/new/$types';

vi.mock('$app/paths', () => ({ resolve: () => '/tokens' }));
afterAll(() => vi.useRealTimers());

async function tokenPage() {
	vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
	const account = createFakeAccount();
	const handle = makeHandle(() => ({ ...readConfig({ CONSOLE_DATA: 'live-fake' }), account }));
	const jar = new Map<string, string>();
	const cookies = {
		get: (name: string) => jar.get(name),
		set: (name: string, value: string) => jar.set(name, value)
	};
	function event(path: string, body?: URLSearchParams) {
		const url = new URL(path, 'http://localhost');
		const request = new Request(
			url,
			body && {
				method: 'POST',
				headers: { 'content-length': String(body.toString().length) },
				body
			}
		);
		return {
			url,
			request,
			cookies,
			locals: {},
			route: { id: '/(app)' + path },
			getClientAddress: () => '127.0.0.1'
		} as unknown as RequestEvent;
	}

	const client = new AccountClient(account, event('/sign-in'));
	const { session } = await client.loginPassword(
		'owner@example.com',
		'correct horse battery staple'
	);
	jar.set(SESSION_COOKIE, session.token);

	async function page(body?: URLSearchParams) {
		const response = await handle({
			event: event('/tokens/new', body),
			resolve: async (e) => {
				const request = e as PageServerLoadEvent;
				const form = body ? await actions.default!(request) : null;
				const data = await load(request);
				const props = {
					data: { ...data, csrf: e.locals.me?.csrf, mode: e.locals.mode },
					form
				} as PageProps;
				return new Response(render(Page, { props }).body);
			}
		});
		expect(response.status).toBe(200);
		return response.text();
	}

	async function form(name: string) {
		const html = await page();
		expect(html).toContain('method="POST"');
		expect(html).toContain('value="buckets:read"');
		expect(html).toMatch(/<button type="submit"[^>]*>(?:<!---->)?Create token/);
		const body = new URLSearchParams({
			name,
			scopes: 'buckets:read',
			buckets: '',
			addresses: '',
			expiry: '90'
		});
		const hidden = /<input type="hidden" name="([^"]+)" value="([^"]*)"/g;
		for (const [, key, value] of html.matchAll(hidden)) body.set(key!, value!);
		return body;
	}

	// Establish the visitor cookie before two requests can share the same token list.
	expect(await page(await form('Seed'))).toContain('Copy it now.');
	const body = await form('Backup');
	return {
		submit: () => page(body),
		async count() {
			const response = await handle({
				event: event('/tokens'),
				resolve: async (e) => Response.json(await list(e as Parameters<typeof list>[0]))
			});
			const { tokens } = (await response.json()) as { tokens: { name: string }[] };
			expect(tokens.some(({ name }) => name === 'Seed')).toBe(true);
			return tokens.filter(({ name }) => name === 'Backup').length;
		}
	};
}

it('one native Create token submission reveals and lists one token', async () => {
	const page = await tokenPage();
	expect(await page.submit()).toContain('Copy it now.');
	expect(await page.count()).toBe(1);
});

describe('before the token form hydrates', () => {
	let count: number;

	// Keep request and rendering failures outside the expected failure.
	beforeAll(async () => {
		const page = await tokenPage();
		const replies = await Promise.all([page.submit(), page.submit()]);
		for (const reply of replies) expect(reply).toContain('Copy it now.');
		count = await page.count();
	});

	it('bug deddf0f8: a second click before the first reply creates only one token', () => {
		expect(count).toBe(1);
	});
});
