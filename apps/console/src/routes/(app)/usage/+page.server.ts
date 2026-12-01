import { loadFailed } from '#lib/server/api.js';
import { recentDays } from '#lib/server/lists.js';
import { KofraError, paginate } from '@kofra/api';
import type { PageServerLoad } from './$types';

/** Every bucket the console can open, across pages. */
async function openNames(locals: App.Locals): Promise<string[]> {
	const names: string[] = [];
	const list = (a: { limit?: number; cursor?: string }) => locals.api.buckets.list(a);
	for await (const b of paginate(list, { limit: 200 })) names.push(b.name);
	return names;
}

export const load: PageServerLoad = async ({ locals }) => {
	const { kind, features } = locals.workspace;
	try {
		const [usage, days, buckets, countsComplete, open] = await Promise.all([
			locals.api.usage.get(),
			features.traffic
				? recentDays(locals.api, 30).catch((err: unknown) => {
						if (
							err instanceof KofraError &&
							err.status === 503 &&
							err.code === 'service_unavailable'
						)
							return null;
						throw err;
					})
				: null,
			locals.api.usage.buckets({ limit: 200 }),
			locals.countsComplete(),
			// Best effort: without it the rows link to the file browser as before.
			features.connect ? openNames(locals).catch(() => null) : null
		]);
		let notice = 'Figures for the last two days are provisional and can still change.';
		if (!days) {
			if (features.traffic) notice = 'Daily history is temporarily unavailable.';
			else if (kind === 'live') notice = 'Downloads and daily history are pending.';
			else
				notice =
					'Stored amounts only: uploads, downloads and requests are not measured for this workspace yet.';
		}
		return {
			usage,
			days,
			notice,
			buckets: buckets.data,
			// Buckets the console can open link to their files; the others to their Open page.
			open,
			countsComplete,
			crumbs: [{ label: 'Usage' }]
		};
	} catch (err) {
		loadFailed(err);
	}
};
