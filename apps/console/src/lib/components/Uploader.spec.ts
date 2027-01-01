import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import Uploader from './Uploader.svelte';

vi.mock('$app/state', () => ({ page: { data: {} } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));

test('asks for a different name when one is taken, and never to delete the stored file', () => {
	const props = { bucket: 'one', prefix: '', canOpen: true, onlist: () => {} };
	const { body } = render(Uploader, { props });
	expect(body).toContain('Uploads never replace a file.');
	expect(body).toContain('choose a different name');
	// The stored file can be the only copy left of a move.
	expect(body).not.toMatch(/delete/i);
});
