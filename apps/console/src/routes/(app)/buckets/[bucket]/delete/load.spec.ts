import { KofraError } from '@kofra/api';
import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import { actions as deleteFiles } from '../delete-files/+page.server.js';
import { actions as stopUploads } from '../stop-uploads/+page.server.js';
import type { PageProps } from './$types';
import { actions, load } from './+page.server.js';
import Page from './+page.svelte';

vi.mock('$app/paths', () => ({
	resolve: (id: string) => id
}));
vi.mock('$app/state', () => ({ page: { data: { csrf: 'example-csrf' } } }));

const refusal = (code: string, status: number) =>
	new KofraError({
		type: 't',
		title: 'Refused',
		status,
		code,
		detail: 'This bucket cannot be deleted.',
		hint: '',
		docs_url: 'u',
		request_id: 'req_1',
		retryable: false
	});

it.each([
	[[], 'Your role does not allow this'],
	[['example'], 'This bucket is protected']
])('shows the delete refusal for protected buckets %j', async (protectedBuckets, title) => {
	const bucket = { name: 'example' };
	const result = await load({
		params: { bucket: bucket.name },
		locals: {
			workspace: { protectedBuckets },
			api: {
				buckets: {
					get: async () => bucket,
					delete: async () => {
						throw refusal('role_forbidden', 403);
					}
				}
			}
		}
	} as unknown as Parameters<typeof load>[0]);

	expect(result).toMatchObject({ blockedTitle: title, plan: null });
});

it.each([
	['a bucket', actions.default!, { confirm: 'other' }],
	['files', deleteFiles.default!, { key: 'a.txt', generation: 'g_1', token: 't' }],
	['unfinished uploads', stopUploads.default!, { token: 't' }]
])('deletes no %s the confirmation did not cover', async (_, action, fields) => {
	const called = vi.fn();
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	const answer = await Promise.resolve(
		action({
			params: { bucket: 'example' },
			request: new Request('https://console.example/', { method: 'POST', body: form }),
			locals: {
				api: { buckets: { delete: called } },
				files: { deleteFiles: called, stopOpenUploads: called }
			}
		} as never)
	).catch((e: unknown) => e);
	expect(answer).toMatchObject({ status: 400 });
	expect(called).not.toHaveBeenCalled();
});

it('says when there are more unfinished uploads than it counted', async () => {
	const uploads = { stale: 0, unreachable: 0, recent: 5000, capped: true, empty: true, token: 't' };
	const data = await load({
		params: { bucket: 'example' },
		locals: {
			workspace: { features: { sample: false }, protectedBuckets: [] },
			api: {
				buckets: {
					get: async () => ({ name: 'example' }),
					delete: async () => {
						throw refusal('bucket_not_empty', 409);
					}
				}
			},
			files: { openUploads: async () => uploads }
		}
	} as unknown as Parameters<typeof load>[0]);
	const { body } = render(Page, { props: { data, form: null } as unknown as PageProps });
	expect(body).toContain('Deleting its files or stopping its uploads does not change that.');
	expect(body).toContain('This bucket has more unfinished uploads than are counted here.');
});

const LIVE = { features: { sample: false }, protectedBuckets: [] };
const DEMO = { features: { sample: true }, protectedBuckets: [] };
const ADVICE =
	/delete (every|the|its|all) files?|first, then|s3 rm|remove (it|them)|empty (it|the)/i;
const KEPT = 'Storage keeps every bucket that has ever held a file or an upload';
const plan = {
	dry_run: true,
	operation: 'buckets.delete',
	summary: 'Deletes the bucket "example", unless it has ever held an object.',
	reversible: false,
	effects: [],
	totals: { buckets: 1, objects: 0, stored_bytes: 0, keys: 0 }
};

/** The page of a bucket whose dry run and deletion answer as given. */
async function open(workspace: object, files: object, dryRun: () => unknown) {
	const locals = {
		workspace,
		files,
		api: {
			buckets: {
				get: async () => ({ name: 'example' }),
				delete: async (o: { dry_run?: boolean }) => {
					if (o.dry_run) return dryRun();
					throw refusal('bucket_not_empty', 409);
				}
			}
		}
	};
	const data = await load({ params: { bucket: 'example' }, locals } as never);
	const show = (form: unknown) =>
		render(Page, { props: { data, form } as unknown as PageProps }).body;
	return { data, show, locals };
}
const refuse = () => {
	throw refusal('bucket_not_empty', 409);
};
const listing = (l: object) => ({
	list: async () => ({ folders: [], files: [], next: null, ...l })
});
const openUploads = (u: object | null) => ({
	access: async () => 'read_write',
	openUploads: async () => {
		if (!u) throw new Error('unreachable');
		return { stale: 0, unreachable: 0, recent: 0, capped: false, empty: true, token: 't', ...u };
	}
});
const failedListing = {
	list: async () => {
		throw new Error('unreachable');
	}
};

it.each([
	['lists as empty', listing({}), 'This bucket looks empty in the console'],
	['lists files', listing({ files: [{}] }), 'This bucket still holds files'],
	['has more to list', listing({ next: 'c' }), 'This bucket cannot be deleted'],
	['cannot be listed', failedListing, 'This bucket cannot be deleted'],
	['has old uploads', openUploads({ stale: 2 }), 'This bucket has unfinished uploads'],
	['has new uploads', openUploads({ recent: 1 }), 'This bucket has unfinished uploads'],
	['has unnamed uploads', openUploads({ unreachable: 1 }), 'This bucket has unfinished uploads'],
	['has files and uploads', openUploads({ empty: false }), 'This bucket still holds files'],
	['cannot be checked for uploads', openUploads(null), 'This bucket cannot be deleted']
])('a bucket that %s is kept, with no advice to clear it', async (_, files, title) => {
	const { data, show } = await open(LIVE, files, refuse);
	expect(data).toMatchObject({ blockedTitle: title, plan: null });
	const body = show(null);
	expect(body).toContain(KEPT);
	expect(body).not.toMatch(ADVICE);
	expect(body).not.toContain('Delete bucket</button>');
});

const confirmed = () => {
	const form = new FormData();
	form.set('confirm', 'example');
	return new Request('https://console.example/', { method: 'POST', body: form });
};

it.each([
	['lists as empty', listing({})],
	['lists files', listing({ files: [{}] })],
	['cannot be listed', failedListing],
	['has no unfinished uploads', openUploads({})]
])('says why storage kept a bucket that %s after its preview passed', async (_, files) => {
	const { show, locals } = await open(LIVE, files, () => plan);
	expect(show(null)).toContain('Storage refuses this if the bucket has ever held a file');
	const answer = await actions.default!({
		params: { bucket: 'example' },
		request: confirmed(),
		locals
	} as never);
	expect(answer).toMatchObject({
		status: 409,
		data: { problem: { message: 'The bucket "example" was not deleted.', requestId: 'req_1' } }
	});
	const body = show((answer as unknown as { data: unknown }).data);
	expect(body).toContain(KEPT);
	expect(body).toContain('unless it has ever held an object.');
	expect(body).not.toMatch(ADVICE);
});

it('says in the demo that a bucket can be deleted once its files are', async () => {
	const advice = 'Delete every file in the bucket first, then delete the bucket.';
	const { data, show, locals } = await open(DEMO, listing({ files: [{}] }), refuse);
	expect(data).toMatchObject({
		blockedTitle: 'This bucket still holds files',
		blocked: { hint: advice }
	});
	expect(show(null)).not.toContain(KEPT);
	const empty = await open(DEMO, listing({}), () => plan);
	expect(empty.show(null)).toContain('Delete bucket</button>');
	expect(empty.show(null)).not.toContain('Storage refuses');
	const answer = await actions.default!({
		params: { bucket: 'example' },
		request: confirmed(),
		locals
	} as never);
	expect(answer).toMatchObject({
		status: 409,
		data: { problem: { message: 'This bucket cannot be deleted.', hint: advice } }
	});
});
