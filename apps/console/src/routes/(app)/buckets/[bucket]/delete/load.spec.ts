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
	['files', deleteFiles.default!, { key: 'a.txt', etag: '"x"', token: 't' }],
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
			workspace: { protectedBuckets: [] },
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
	expect(body).toContain('This bucket has more unfinished uploads than are counted here.');
});

it.each([
	['empty', { folders: [], files: [], next: null }, 'This bucket looks empty but is not'],
	['in use', { folders: [], files: [{}], next: null }, 'This bucket still holds files']
])('says why a bucket that lists as %s is kept', async (_, listing, title) => {
	const result = await load({
		params: { bucket: 'example' },
		locals: {
			workspace: { protectedBuckets: [] },
			files: { list: async () => listing },
			api: {
				buckets: {
					get: async () => ({ name: 'example' }),
					delete: async () => {
						throw refusal('bucket_not_empty', 409);
					}
				}
			}
		}
	} as unknown as Parameters<typeof load>[0]);
	expect(result).toMatchObject({ blockedTitle: title, plan: null });
});

it.each([
	['empty', { folders: [], files: [], next: null }, 'has held files or uploads before'],
	['in use', { folders: [], files: [{}], next: null }, 'This bucket cannot be deleted.']
])('says why storage refused to delete a bucket that lists as %s', async (_, listing, message) => {
	const form = new FormData();
	form.set('confirm', 'example');
	const answer = await actions.default!({
		params: { bucket: 'example' },
		request: new Request('https://console.example/', { method: 'POST', body: form }),
		locals: {
			files: { list: async () => listing },
			api: {
				buckets: {
					delete: async () => {
						throw refusal('bucket_not_empty', 409);
					}
				}
			}
		}
	} as never);
	expect(answer).toMatchObject({
		status: 409,
		data: { problem: { message: expect.stringContaining(message) } }
	});
});
