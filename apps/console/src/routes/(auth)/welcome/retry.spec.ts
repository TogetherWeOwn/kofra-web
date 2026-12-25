import { isRedirect, type Cookies, type RequestEvent } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { AccountClient } from '#lib/server/account/client.js';
import { createFakeAccount } from '#lib/server/account/fake.js';
import { clearSession } from '#lib/server/account/session.js';
import { afterSignIn } from '#lib/server/account/start.js';
import type { SignInAnswer } from '#lib/server/account/types.js';
import { actions, load } from './+page.server.js';
import Page from './+page.svelte';
import type { ActionData, PageData } from './$types';

vi.mock('$app/paths', () => ({ resolve: () => '/sign-out' }));

const url = new URL('https://console.example/welcome');
const login = { email: 'new@example.com', password: 'correct horse battery staple' };

/** What a browser holds: its cookies, and the hidden fields of the page it shows. */
async function visitor() {
	const service = createFakeAccount();
	const keys: (string | null)[] = [];
	let lose: 'before' | 'after' | 'late' | undefined;
	let arrive = async () => {};
	let ignoreKeys = false;
	const upstream = {
		async fetch(req: Request) {
			if (!req.url.endsWith('/workspaces')) return service.fetch(req);
			keys.push(req.headers.get('Idempotency-Key'));
			if (ignoreKeys) req.headers.delete('Idempotency-Key');
			const losing = lose;
			lose = undefined;
			if (losing === 'before') throw new Error('The request was lost.');
			if (losing === 'late') {
				arrive = async () => void (await service.fetch(req));
				throw new Error('The console stopped waiting.');
			}
			const answer = await service.fetch(req);
			if (losing === 'after') throw new Error('The answer was lost.');
			return answer;
		}
	};
	const cookiesFor = (store: Map<string, string>) =>
		({
			get: (name: string) => store.get(name),
			set: (name: string, value: string) => void store.set(name, value),
			delete: (name: string) => void store.delete(name),
			serialize: () => ''
		}) as unknown as Cookies;
	const jar = new Map<string, string>();
	const cookies = cookiesFor(jar);
	const event = (request: Request) =>
		({ url, request, cookies, getClientAddress: () => '192.0.2.1' }) as unknown as RequestEvent;
	const guest = new AccountClient(upstream, event(new Request(url)));
	await guest.signup({ ...login, invite: 'inv-e2e', name: 'New Customer' });
	const answer: SignInAnswer = await guest.loginPassword(login.email, login.password);
	const account = guest.withSession(answer.session.token);

	const show = async (form: ActionData = null) => {
		const input = { ...event(new Request(url)), locals: { account, me: await account.resolve() } };
		const data = (await load(input as unknown as Parameters<typeof load>[0])) as PageData;
		const html = render(Page, { props: { data, form } }).body;
		return /name="key" value="([^"]*)"/.exec(html)?.[1] ?? '';
	};
	return {
		keys,
		jar,
		loseNext: (when: NonNullable<typeof lose>) => (lose = when),
		/** The save of a request that was lost `late`. */
		arrive: () => arrive(),
		withoutKeySupport: () => (ignoreKeys = true),
		clear: () => clearSession(cookies),
		signIn: (otherJar?: Map<string, string>) =>
			afterSignIn(guest, answer, otherJar ? cookiesFor(otherJar) : cookies),
		workspaces: async () => (await account.resolve()).workspaces.map((ws) => ws.name),
		show,
		/** Sends the form. Answers what the page then shows, or where it leads. */
		async send(key: string | undefined, name = 'Photos') {
			const request = new Request(url, {
				method: 'POST',
				body: new URLSearchParams({ name, ...(key === undefined ? {} : { key }) })
			});
			const locals = { account, me: { user: { totp: false } } };
			try {
				return await actions.default!({ ...event(request), locals } as unknown as Parameters<
					NonNullable<typeof actions.default>
				>[0]);
			} catch (err) {
				if (isRedirect(err)) return err.location;
				throw err;
			}
		}
	};
}

it('makes one workspace when the answer is lost after the save and the form is sent again', async () => {
	const v = await visitor();
	const key = await v.show();
	v.loseNext('after');
	expect(await v.send(key)).toMatchObject({ status: 503, data: { name: 'Photos' } });
	expect(await v.workspaces()).toEqual(['Photos']);

	expect(await v.send(key)).toBe('/welcome');
	expect(await v.workspaces()).toEqual(['Photos']);
	expect(v.keys).toEqual([key, key]);
});

it('makes one workspace when the browser never sees the answer, or sends the form twice', async () => {
	const v = await visitor();
	const key = await v.show();
	const before = new Map(v.jar);
	expect(await v.send(key)).toBe('/welcome');
	v.jar.clear();
	for (const [name, value] of before) v.jar.set(name, value);
	expect(await v.send(key)).toBe('/welcome');
	expect(await v.workspaces()).toEqual(['Photos']);

	const twice = await visitor();
	const form = await twice.show();
	await Promise.all([twice.send(form), twice.send(form)]);
	expect(await twice.workspaces()).toEqual(['Photos']);
});

it('renders the same key after an error and after a reload, without any script', async () => {
	const v = await visitor();
	const key = await v.show();
	expect(key).toMatch(/^[0-9a-f-]{36}$/);
	v.loseNext('before');
	const refused = await v.send(key);
	expect(await v.show(refused as ActionData)).toBe(key);
	expect(await v.show()).toBe(key);

	// The form of an open tab keeps its key when the cookie is gone.
	v.jar.clear();
	v.loseNext('before');
	expect(await v.show((await v.send(key)) as ActionData)).toBe(key);
});

it('gives the next workspace a new key, also with the same name', async () => {
	const v = await visitor();
	const first = await v.show();
	const other = await visitor();
	expect(await other.show()).not.toBe(first);

	expect(await v.send(first)).toBe('/welcome');
	expect(v.jar.size).toBe(0);
	expect(await v.send(undefined)).toBe('/welcome');
	expect(v.keys[1]).not.toBe(first);
	expect(await v.workspaces()).toEqual(['Photos', 'Photos']);
});

it.each([undefined, '', 'has space', 'caf\u00e9', 'line\nbreak', 'k'.repeat(256)])(
	'creates a workspace when the browser sends the key %j',
	async (key) => {
		for (const cookie of [false, true]) {
			const v = await visitor();
			await v.show();
			const name = [...v.jar.keys()][0]!;
			if (cookie && key !== undefined) v.jar.set(name, key);
			else v.jar.clear();
			expect(await v.send(key)).toBe('/welcome');
			expect(await v.workspaces()).toEqual(['Photos']);
			expect(v.keys[0]).toMatch(/^[0-9a-f-]{36}$/);
		}
	}
);

it('shares one key between a lost first workspace and the form that follows', async () => {
	const v = await visitor();
	v.loseNext('late');
	expect(await v.signIn()).toBe('/start');
	const key = await v.show();
	await v.arrive();
	expect(await v.send(key)).toBe('/welcome');
	expect(v.keys).toEqual(['first-workspace', 'first-workspace']);
	expect(await v.workspaces()).toEqual(["New's workspace"]);
});

it('asks for no name when the first workspace was saved and only its answer was lost', async () => {
	const v = await visitor();
	v.loseNext('after');
	expect(await v.signIn()).toBe('/start');
	await expect(v.show()).rejects.toMatchObject({ status: 303, location: '/' });
	expect(v.jar.size).toBe(0);
	expect(await v.workspaces()).toEqual(["New's workspace"]);
});

it('makes one workspace when the page is reloaded before a late save', async () => {
	const v = await visitor();
	const key = await v.show();
	v.loseNext('late');
	await v.send(key);
	const reloaded = await v.show();
	await v.arrive();
	expect(await v.send(reloaded)).toBe('/welcome');
	expect(await v.workspaces()).toEqual(['Photos']);
});

it('makes one first workspace when two sign-ins run at once', async () => {
	const v = await visitor();
	expect(await Promise.all([v.signIn(), v.signIn()])).toEqual(['/start', '/start']);
	expect(await v.workspaces()).toEqual(["New's workspace"]);

	const mixed = await visitor();
	const stale = new Map([['__Host-kofra_new_workspace', '11111111-1111-1111-1111-111111111111']]);
	expect(await Promise.all([mixed.signIn(stale), mixed.signIn()])).toEqual(['/start', '/start']);
	expect(mixed.keys).toEqual(['first-workspace', 'first-workspace']);
	expect(await mixed.workspaces()).toEqual(["New's workspace"]);
});

it('clears the workspace key cookie when the session is cleared', async () => {
	const v = await visitor();
	await v.show();
	expect(v.jar.size).toBe(1);
	v.clear();
	expect(v.jar.size).toBe(0);
});

it('reuses a valid key across retries and keeps a valid cookie when the form key is malformed', async () => {
	const v = await visitor();
	const longest = 'k'.repeat(255);
	v.loseNext('after');
	expect(await v.send(longest)).toMatchObject({ status: 503 });
	expect(await v.send(longest)).toBe('/welcome');
	expect(v.keys).toEqual([longest, longest]);
	expect(await v.workspaces()).toEqual(['Photos']);

	const v2 = await visitor();
	const shown = await v2.show();
	v2.loseNext('after');
	expect(await v2.send('has space')).toMatchObject({ status: 503 });
	expect(await v2.send('has space')).toBe('/welcome');
	expect(v2.keys).toEqual([shown, shown]);
	expect(await v2.workspaces()).toEqual(['Photos']);
});

it('creates workspaces on an API that does not read the key', async () => {
	const v = await visitor();
	v.withoutKeySupport();
	expect(await v.send(await v.show())).toBe('/welcome');
	expect(await v.workspaces()).toEqual(['Photos']);
});
