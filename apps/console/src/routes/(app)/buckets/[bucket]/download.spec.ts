import type { RequestEvent } from '@sveltejs/kit';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { readConfig } from '#lib/server/config.js';
import { makeHandle } from '#lib/server/handle.js';
import { load } from './+page.server.js';
import BucketPage from './+page.svelte';
import { GET as download } from './download/+server.js';
import type { PageData } from './$types';

vi.mock('$app/paths', () => ({
	resolve: (id: string, params?: { bucket: string }) =>
		id.replace('/(app)', '').replace('[bucket]', params?.bucket ?? '')
}));

const bucket = 'test-bucket';
const path = `/buckets/${bucket}`;
const prefix = 'reports/';
const key = prefix + 'café & tea.txt';
const date = '2026-01-02T00:00:00Z';
const target = 'https://storage.example.test/synthetic-download';

function liveConsole(flag?: string) {
	const paths: string[] = [];
	const handle = makeHandle(() =>
		readConfig({
			CONSOLE_DATA: 'live',
			CONSOLE_DOWNLOAD_LINKS: flag,
			ASSERTION_KEY: '0a'.repeat(32),
			ACCOUNT: {
				async fetch() {
					return Response.json({
						user: { id: 'usr_example' },
						session: { id: 'ses_example' },
						csrf: 'csrf_test_0123456789',
						workspaces: [{ id: 'ws_example', name: 'Example', role: 'owner', state: 'active' }],
						needs: null
					});
				}
			},
			API: {
				async fetch(request: Request) {
					expect(request.headers.get('authorization')).toMatch(/^Bearer /);
					const url = new URL(request.url);
					paths.push(url.pathname);
					switch (url.pathname) {
						case `/v1${path}`:
							return Response.json({
								name: bucket,
								created_at: date,
								stored_bytes: 10,
								object_count: 1
							});
						case `/v1${path}/objects`:
							expect(Object.fromEntries(url.searchParams)).toEqual({
								delimiter: '/',
								limit: '200',
								prefix,
								cursor: 'test+cursor'
							});
							return Response.json({
								data: [{ key, size_bytes: 10, last_modified_at: date }],
								prefixes: [prefix + 'archive/'],
								next_cursor: 'next+page'
							});
						case '/v1/objects/presign':
							expect(await request.json()).toEqual({
								bucket,
								key,
								method: 'GET',
								expires_in_seconds: 300
							});
							return Response.json({ url: target });
						default:
							throw new Error(`Unexpected API call: ${url.pathname}`);
					}
				}
			}
		})
	);
	const open = (href: string, onDownload = false) => {
		const url = new URL(href, 'https://console.example.test');
		const event = {
			url,
			request: new Request(url),
			params: { bucket },
			route: { id: `/(app)/buckets/[bucket]${onDownload ? '/download' : ''}` },
			locals: {},
			cookies: {
				get: (name: string) => (name === '__Host-kofra_session' ? 'test-session' : undefined)
			},
			getClientAddress: () => '192.0.2.1'
		} as unknown as RequestEvent;
		return handle({
			event,
			resolve: async (resolved) => {
				if (onDownload) return download(resolved as Parameters<typeof download>[0]);
				const result = await load(resolved as Parameters<typeof load>[0]);
				return new Response(render(BucketPage, { props: { data: result as PageData } }).body);
			}
		});
	};
	return { open, paths };
}

const folderUrl = `${path}?prefix=reports%2F&cursor=test%2Bcursor`;

it('renders a live Download link and passes its full key to the presign route', async () => {
	const { open, paths } = liveConsole('true');
	const page = await open(folderUrl);
	expect(page.status).toBe(200);
	const html = await page.text();
	expect(html).toContain('archive/');
	expect(html).toContain('cursor=next%2Bpage');
	expect(html).toContain('Delete bucket');
	expect(html).not.toContain('Delete selected');
	const href = html.match(/href="([^"]+)" aria-label="Download café &amp; tea\.txt"/)?.[1];
	expect(href).toBe(`${path}/download?key=${encodeURIComponent(key)}`);
	expect(paths).toEqual([`/v1${path}`, `/v1${path}/objects`]);

	const result = await open(href!, true);
	expect(result.status).toBe(303);
	expect(result.headers.get('cache-control')).toBe('no-store');
	expect(result.headers.get('location')).toBe(target);
});

it.each([undefined, 'false'])('hides live Download links when the flag is %s', async (flag) => {
	const { open, paths } = liveConsole(flag);
	const page = await open(folderUrl);
	expect(page.status).toBe(200);
	const html = await page.text();
	expect(html).toContain('and an S3 client to upload files');
	expect(html).not.toContain('/download?key=');
	expect(paths).toEqual([`/v1${path}`]);
});
