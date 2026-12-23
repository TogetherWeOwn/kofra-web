import { expect, it, vi } from 'vitest';
import { load } from './+page.server.js';

vi.mock('$app/paths', () => ({ resolve: (id: string) => id }));

it('offers the revoke when the list that holds the key name cannot be read', async () => {
	const plan = { dry_run: true };
	const keys = {
		revoke: async () => plan,
		list: async () => {
			throw new Error('The key list is too long.');
		}
	};
	expect(
		await load({ params: { id: 'EXAMPLEKEY0000000001' }, locals: { api: { keys } } } as never)
	).toMatchObject({ id: 'EXAMPLEKEY0000000001', name: null, plan });
});
