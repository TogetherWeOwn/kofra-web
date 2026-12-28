import { Kofra } from '@kofra/api';
import { describe, expect, it, vi } from 'vitest';
import { tenant0Workspace } from '#lib/server/workspace.js';
import { load as newKeyLoad } from './keys/new/+page.server.js';
import { load as usageLoad } from './usage/+page.server.js';

vi.mock('$app/paths', () => ({ resolve: (route: string) => route.replace('/(app)', '') }));

/** An API whose bucket list answers `pages` in order and fails when it is asked for one more. */
function apiWith(pages: { names: string[]; next: string | null }[]) {
	const cursors: (string | null)[] = [];
	const api = new Kofra({
		token: 'example',
		baseUrl: 'https://api.example.test',
		maxRetries: 0,
		fetch: async (input) => {
			const { pathname, searchParams } = new URL(String(input));
			if (pathname === '/v1/usage') return Response.json({});
			if (pathname === '/v1/usage/buckets') return Response.json({ data: [], next_cursor: null });
			const page = pages[cursors.length];
			cursors.push(searchParams.get('cursor'));
			if (!page) return Response.json({ code: 'internal_error' }, { status: 500 });
			return Response.json({ data: page.names.map((name) => ({ name })), next_cursor: page.next });
		}
	});
	return { api, cursors };
}

const lists = {
	Usage: async (api: Kofra) => {
		const locals = {
			api,
			workspace: tenant0Workspace('Example workspace', 'KFCONSOLE00000001', []),
			countsComplete: async () => true
		};
		const event = { locals } as unknown as Parameters<typeof usageLoad>[0];
		return ((await usageLoad(event)) as { open: string[] | null }).open;
	},
	'New key': async (api: Kofra) => {
		const event = {
			url: new URL('https://console.example.test/keys/new'),
			locals: { api, files: {} }
		} as unknown as Parameters<typeof newKeyLoad>[0];
		return ((await newKeyLoad(event)) as { buckets: string[] }).buckets;
	}
};

describe.each(Object.entries(lists))('bucket names on %s', (_, names) => {
	it.each([
		{
			label: 'passes an empty page with a new cursor',
			pages: [
				{ names: ['alpha'], next: 'c1' },
				{ names: [], next: 'c2' },
				{ names: ['beta'], next: null }
			],
			listed: ['alpha', 'beta'],
			sent: [null, 'c1', 'c2']
		},
		{
			label: 'passes an empty first page',
			pages: [
				{ names: [], next: 'c1' },
				{ names: ['alpha'], next: null }
			],
			listed: ['alpha'],
			sent: [null, 'c1']
		},
		{
			label: 'ends at a null cursor on an empty page',
			pages: [
				{ names: ['alpha'], next: 'c1' },
				{ names: [], next: null }
			],
			listed: ['alpha'],
			sent: [null, 'c1']
		},
		{
			label: 'ends when an empty page repeats a cursor',
			pages: [
				{ names: ['alpha'], next: 'c1' },
				{ names: [], next: 'c1' }
			],
			listed: ['alpha'],
			sent: [null, 'c1']
		}
	])('$label', async ({ pages, listed, sent }) => {
		const { api, cursors } = apiWith(pages);
		expect(await names(api)).toEqual(listed);
		expect(cursors).toEqual(sent);
	});
});
