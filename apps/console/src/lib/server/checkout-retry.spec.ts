import type { Cookies } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import Billing from '../../routes/(app)/billing/+page.svelte';
import {
	actions as billingActions,
	load as loadBilling
} from '../../routes/(app)/billing/+page.server.js';
import type { PageProps as BillingProps } from '../../routes/(app)/billing/$types';
import Start from '../../routes/(app)/start/+page.svelte';
import {
	actions as startActions,
	load as loadStart
} from '../../routes/(app)/start/+page.server.js';
import type { PageProps as StartProps } from '../../routes/(app)/start/$types';
import { checkoutRetry } from './checkout.js';

vi.mock('$app/paths', () => ({ resolve: () => '/billing/terms' }));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'test-csrf' } } }));

const termsRevision = 'a'.repeat(64);
const option = {
	label: 'Storage',
	interval: 'month',
	interval_count: 1,
	amount: 5,
	first_term_amount: null,
	minimum_monthly: 5,
	capacity_tb: null,
	downloads_tb: null,
	founders_spots_left: null
};
const billingState = {
	capacity_status: 'awaiting_payment',
	status: 'none',
	checkout: true,
	preferred_plan: 'payg',
	usage: { stored_bytes: 0, stored_gb_month: 0, requests: 0 },
	options: [
		{ ...option, id: 'payg' },
		{ ...option, id: 'capacity' }
	],
	actions: {},
	pricing: {
		extra_per_gb: 0.01,
		download_multiple: 3,
		tax_inclusive_regions: ['EU'],
		refund_window_days: 14
	},
	terms: { revision: termsRevision }
};

type FixtureEvent = { url: URL; cookies: Cookies; locals: App.Locals; request: Request };
const routes = [
	['/start', startActions.checkout!, loadStart],
	['/billing', billingActions.checkout!, loadBilling]
] as unknown as [string, (event: FixtureEvent) => unknown, (event: FixtureEvent) => unknown][];

test.each(routes)(
	'renders the restored choices on %s after billing state recovers',
	async (path, action, load) => {
		const jar = new Map<string, string>();
		const cookies = {
			get: (key: string) => jar.get(key),
			set: (key: string, value: string) => jar.set(key, value),
			delete: (key: string) => jar.delete(key)
		} as unknown as Cookies;
		let offline = true;
		let soldOut = false;
		const locals = {
			mode: 'live',
			selfServe: { on: true },
			member: { id: 'ws_test', state: 'active' },
			me: { session: { id: 'ses_test' } },
			workspace: { features: { billing: true } },
			apiFetch: async (apiPath: string) => {
				if (offline) return new Response(null, { status: 503 });
				if (apiPath === '/billing/v1/state') {
					const options = [
						billingState.options[0],
						{ ...billingState.options[1], founders_spots_left: soldOut ? 0 : null }
					];
					return Response.json({ ...billingState, options });
				}
				return Response.json({ url: 'https://checkout.stripe.com/test' });
			}
		} as unknown as App.Locals;
		const fields = new URLSearchParams({
			plan: 'capacity',
			tax_region: 'EU',
			renewal: 'yes',
			start_now: 'yes',
			terms_revision: termsRevision
		});
		const url = new URL(path, 'https://console.example.invalid');
		const post = new Request(url, { method: 'POST', body: fields });
		const get = new Request(url);
		const event = { url, cookies, locals, request: post };

		await expect(action(event)).resolves.toMatchObject({ status: 503 });
		await expect(load(event)).rejects.toMatchObject({
			status: 503,
			body: { checkoutRecovery: path.slice(1) }
		});
		expect(
			checkoutRetry(cookies, { ...locals, member: { ...locals.member!, id: 'ws_other' } })
		).toBeNull();
		expect(
			checkoutRetry(cookies, {
				...locals,
				me: { ...locals.me!, session: { ...locals.me!.session, id: 'ses_other' } }
			})
		).toBeNull();

		offline = false;
		const renderPage = async () => {
			const data = await load({ ...event, request: get });
			return path === '/start'
				? render(Start, { props: { data } as StartProps }).body
				: render(Billing, { props: { data } as BillingProps }).body;
		};
		const body = await renderPage();
		expect(body).toMatch(/<option value="capacity" selected/);
		expect(body).toMatch(/<option value="EU" selected/);
		expect(body).toMatch(/name="renewal" value="yes" required/);
		expect(body).toMatch(/name="start_now" value="yes"/);
		expect(body).not.toMatch(
			/<input[^>]+(?:name="(?:renewal|start_now)"[^>]+checked|checked[^>]+name="(?:renewal|start_now)")/
		);

		soldOut = true;
		expect(await renderPage()).not.toMatch(
			/<option[^>]+(?:value="capacity"[^>]+selected|selected[^>]+value="capacity")/
		);
		await expect(
			action({ ...event, request: new Request(url, { method: 'POST', body: fields }) })
		).rejects.toMatchObject({ status: 303 });
		expect(checkoutRetry(cookies, locals)).toBeNull();
	}
);
