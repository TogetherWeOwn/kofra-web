import { expect, it } from 'vitest';
import { load } from './+page.server.js';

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
