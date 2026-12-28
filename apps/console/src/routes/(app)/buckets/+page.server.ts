import { loadFailed } from '#lib/server/api.js';
import { createBucket } from '#lib/server/create-bucket.js';
import { KofraError, type Kofra } from '@kofra/api';
import type { Actions, PageServerLoad } from './$types';

const goneName = (name: string | null, present: string[]) =>
	name && /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) && !present.includes(name) ? name : null;

const notFound = (api: Kofra, bucket: string) =>
	api.buckets.get({ bucket }).then(
		() => false,
		(err: unknown) => err instanceof KofraError && err.status === 404
	);

export const load: PageServerLoad = async ({ locals, url }) => {
	const cursor = url.searchParams.get('cursor') ?? undefined;
	try {
		const [page, others, countsCapped] = await Promise.all([
			locals.api.buckets.list({ limit: 100, cursor }),
			cursor === undefined && locals.files.otherBuckets ? locals.files.otherBuckets() : [],
			locals.countsCapped?.() ?? false
		]);
		const { protectedBuckets } = locals.workspace;
		// Capped counts can leave out a bucket the console has not opened, and reading it finds nothing.
		const gone =
			cursor === undefined && !countsCapped
				? goneName(url.searchParams.get('deleted'), [
						...protectedBuckets,
						...[...page.data, ...others].map((b) => b.name)
					])
				: null;
		return {
			others,
			countsCapped,
			protectedBuckets,
			buckets: page.data,
			next: page.next_cursor,
			paged: cursor !== undefined,
			deleted: gone && (!page.next_cursor || (await notFound(locals.api, gone))) ? gone : null,
			create: url.searchParams.has('create'),
			crumbs: [{ label: 'Buckets' }]
		};
	} catch (err) {
		loadFailed(err);
	}
};

export const actions: Actions = { create: createBucket };
