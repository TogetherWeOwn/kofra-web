import { render } from 'svelte/server';
import { expect, test, vi } from 'vitest';
import Uploader, { queuedUpload } from './Uploader.svelte';

vi.mock('$app/state', () => ({ page: { data: {} } }));
vi.mock('$app/paths', () => ({
	resolve: (path: string, { bucket }: { bucket: string }) => path.replace('[bucket]', bucket)
}));

test('asks for a different name when one is taken, and never to delete the stored file', () => {
	const props = { bucket: 'one', prefix: '', canOpen: true, onlist: () => {} };
	const { body } = render(Uploader, { props });
	expect(body).toContain('Uploads never replace a file.');
	expect(body).toContain('choose a different name');
	// The stored file can be the only copy left of a move.
	expect(body).not.toMatch(/delete/i);
});

test('unconfirmed uploads keep their original file link across bucket changes', () => {
	const first = queuedUpload(0, 'one', 'folder/a b', 10);
	const next = queuedUpload(1, 'two', 'folder/a b', 20);
	expect(first.href).toBe('/(app)/buckets/one/file?key=folder%2Fa%20b');
	expect(next.href).toBe('/(app)/buckets/two/file?key=folder%2Fa%20b');
});
