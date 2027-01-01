import { expect, it } from 'vitest';
import { bucketList } from './bucket-list.js';

it('refreshes every write control when access changes during an upload', async () => {
	let access = 'read_write';
	const locals = {
		api: { buckets: { get: async () => ({ name: 'photos' }) } },
		files: { list: async () => ({}), access: async () => access },
		workspace: {
			features: { deleteFiles: true, deleteBuckets: true, sample: false },
			protectedBuckets: []
		},
		countsComplete: async () => true
	} as unknown as App.Locals;
	const refresh = () =>
		bucketList(locals, 'photos', new URL('https://console.example/buckets/photos'));
	const page = await refresh();
	expect(page).toMatchObject({ canWrite: true, canDelete: true, canDeleteBucket: true });
	access = 'read';
	expect({ ...page, ...(await refresh()) }).toMatchObject({
		access: 'read',
		canWrite: false,
		canDelete: false,
		canDeleteBucket: false
	});
});
