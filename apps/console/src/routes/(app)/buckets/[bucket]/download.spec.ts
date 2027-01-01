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
const content = '<script>1</script>';

function liveConsole(role = 'owner') {
	const paths: string[] = [];
	const handle = makeHandle(() =>
		readConfig({
			CONSOLE_DATA: 'live',
			ASSERTION_KEY: '0a'.repeat(32),
			ACCOUNT: {
				async fetch() {
					return Response.json({
						user: { id: 'usr_example' },
						session: { id: 'ses_example' },
						csrf: 'csrf_test_0123456789',
						workspaces: [{ id: 'ws_example', name: 'Example', role, state: 'active' }],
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
								expires_in_seconds: 900
							});
							return Response.json({ url: target });
						default:
							throw new Error(`Unexpected API call: ${url.pathname}`);
					}
				}
			},
			OUTBOUND: {
				async fetch(request: Request) {
					expect(request.url).toBe(target);
					expect([...request.headers]).toEqual([['range', 'bytes=0-']]);
					return new Response(content, {
						status: 206,
						headers: {
							'content-type': 'text/html',
							'content-range': 'bytes 0-17/18',
							etag: '"e"',
							'x-amz-request-id': 'internal'
						}
					});
				}
			}
		})
	);
	const open = (href: string, onDownload = false) => {
		const url = new URL(href, 'https://console.example.test');
		const event = {
			url,
			request: new Request(url, { headers: onDownload ? { range: 'bytes=0-' } : {} }),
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

it('renders a live Download link and saves the file under its own name', async () => {
	const { open, paths } = liveConsole();
	const page = await open(folderUrl);
	expect(page.status).toBe(200);
	const html = await page.text();
	expect(html).toContain('archive/');
	expect(html).toContain('cursor=next%2Bpage');
	expect(html).toContain('Delete bucket');
	expect(html).toContain('Delete selected');
	expect(html).toContain('Upload files');
	expect(html).toContain(
		`${path}/file?key=${encodeURIComponent(key)}&amp;cursor=${encodeURIComponent('test+cursor')}`
	);
	const href = html.match(/href="([^"]+)" aria-label="Download café &amp; tea\.txt"/)?.[1];
	expect(href).toBe(`${path}/download?key=${encodeURIComponent(key)}`);
	expect(paths).toEqual([`/v1${path}`, `/v1${path}/objects`]);

	const result = await open(href!, true);
	expect(result.status).toBe(206);
	expect(await result.text()).toBe(content);
	expect(result.headers.get('cache-control')).toBe('private, no-store');
	expect(result.headers.get('content-range')).toBe('bytes 0-17/18');
	// Never shown on the console's own address, whatever type it was stored with.
	expect(result.headers.get('content-type')).toBe('application/octet-stream');
	expect(result.headers.get('content-disposition')).toBe(
		`attachment; filename="caf_ & tea.txt"; filename*=UTF-8''caf%C3%A9%20%26%20tea.txt`
	);
	expect(result.headers.get('x-amz-request-id')).toBeNull();
});

it('gives a viewer the list and downloads, without anything that changes the bucket', async () => {
	const html = await (await liveConsole('viewer').open(folderUrl)).text();
	expect(html).toContain('Your role can open and download files');
	expect(html).toContain('aria-label="Download café &amp; tea.txt"');
	for (const control of ['Upload files', 'Delete selected', 'Delete bucket', 'type="checkbox"'])
		expect(html).not.toContain(control);
});
