import { loadFailed } from '#lib/server/api.js';
import { createBucket } from '#lib/server/create-bucket.js';
import type { Actions, PageServerLoad } from './$types';

const goneName = (name: string | null, present: string[]) =>
	name && /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) && !present.includes(name) ? name : null;

export const load: PageServerLoad = async ({ locals, url }) => {
	const cursor = url.searchParams.get('cursor') ?? undefined;
	try {
		const [page, others, countsCapped] = await Promise.all([
			locals.api.buckets.list({ limit: 100, cursor }),
			cursor === undefined && locals.files.otherBuckets ? locals.files.otherBuckets() : [],
			locals.countsCapped?.() ?? false
		]);
		return {
			others,
			countsCapped,
			protectedBuckets: locals.workspace.protectedBuckets,
			buckets: page.data,
			next: page.next_cursor,
			paged: cursor !== undefined,
			deleted: goneName(
				url.searchParams.get('deleted'),
				page.data.map((b) => b.name)
			),
			create: url.searchParams.has('create'),
			crumbs: [{ label: 'Buckets' }]
		};
	} catch (err) {
		loadFailed(err);
	}
};

export const actions: Actions = { create: createBucket };
