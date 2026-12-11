import { KofraError } from '@kofra/api';
import { expect, it, vi } from 'vitest';
import { actions as deleteFiles } from '../delete-files/+page.server.js';
import { actions as stopUploads } from '../stop-uploads/+page.server.js';
import { actions, load } from './+page.server.js';

vi.mock('$app/paths', () => ({
	resolve: (id: string) => id
}));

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
						throw new KofraError({
							type: 't',
							title: 'Forbidden',
							status: 403,
							code: 'role_forbidden',
							detail: 'Deleting this bucket is forbidden.',
							hint: '',
							docs_url: 'u',
							request_id: 'req_1',
							retryable: false
						});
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
