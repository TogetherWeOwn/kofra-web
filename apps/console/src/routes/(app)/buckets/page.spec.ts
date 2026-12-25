import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { liveWorkspace } from '#lib/server/workspace.js';
import type { PageProps } from './$types';
import { load } from './+page.server.js';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({ resolve: (path: string) => path.replace('/(app)', '') }));
vi.mock('$app/state', () => ({ page: { data: {} } }));

it.each(['files', 'Bad_Name'])(
	'announces no delete for %s, which is still listed or not a bucket name',
	async (deleted) => {
		const page = await load({
			locals: {
				api: { buckets: { list: async () => ({ data: [{ name: 'files' }], next_cursor: null }) } },
				files: {},
				workspace: { protectedBuckets: [] }
			},
			url: new URL(`https://console.example/buckets?${new URLSearchParams({ deleted })}`)
		} as unknown as Parameters<typeof load>[0]);
		expect(page).toMatchObject({ deleted: null });
	}
);

it.each([
	['owner', true],
	['admin', true],
	['member', true],
	['viewer', false],
	['billing', false]
] as const)('offers bucket creation by role: %s %s', (role, offered) => {
	const data = {
		ws: liveWorkspace('Example workspace', role),
		create: true,
		buckets: [],
		others: [],
		protectedBuckets: []
	};
	const { body } = render(Page, { props: { data, form: null } as unknown as PageProps });
	expect(body.includes('Create bucket')).toBe(offered);
	expect(body.includes('name="name"')).toBe(offered);
	expect(body.includes('An owner, admin or member of the workspace can create one.')).toBe(
		!offered
	);
});
