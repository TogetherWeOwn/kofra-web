// resolve() inserts parameters as given: bucket names (lowercase letters, digits, hyphens)
// and key IDs (capitals and digits) need no escaping; object keys and cursors go in the
// query string, escaped here.
import { resolve } from '$app/paths';

const q = (v: string) => encodeURIComponent(v);

export const bucketHref = (bucket: string, prefix = '') =>
	prefix
		? resolve(`/(app)/buckets/[bucket]?prefix=${q(prefix)}`, { bucket })
		: resolve('/(app)/buckets/[bucket]', { bucket });
/** `search` is the query of the page whose list it is. */
export const bucketListingHref = (bucket: string, search: string) =>
	resolve('/(app)/buckets/[bucket]/listing', { bucket }) + search;
export const bucketDeleteHref = (bucket: string) =>
	resolve('/(app)/buckets/[bucket]/delete', { bucket });
export const downloadHref = (bucket: string, key: string) =>
	resolve(`/(app)/buckets/[bucket]/download?key=${q(key)}`, { bucket });
const folderOf = (key: string) => key.slice(0, key.lastIndexOf('/') + 1);
/** `cursor` is the page of the listing the file was opened from, to go back to. */
export const fileHref = (bucket: string, key: string, cursor: string | null = null) =>
	resolve(
		`/(app)/buckets/[bucket]/file?key=${q(key)}${cursor === null ? '' : `&cursor=${q(cursor)}`}`,
		{ bucket }
	);
/** The page of the listing that shows a file. */
export const fileFolderHref = (bucket: string, key: string, cursor: string | null = null) =>
	cursor === null
		? bucketHref(bucket, folderOf(key))
		: bucketPageHref(bucket, folderOf(key), cursor);
export const fileDeleteHref = (bucket: string, key: string, cursor: string | null = null) =>
	resolve(
		`/(app)/buckets/[bucket]/delete-files?prefix=${q(folderOf(key))}&key=${q(key)}${cursor === null ? '' : `&cursor=${q(cursor)}`}`,
		{ bucket }
	);
/** The confirmation page of a move; the form adds the file and where it goes. */
export const fileMoveAction = (bucket: string) =>
	resolve('/(app)/buckets/[bucket]/move', { bucket });
export const bucketsPageHref = (cursor: string) => resolve(`/(app)/buckets?cursor=${q(cursor)}`);
export const keyRevokeHref = (id: string) => resolve('/(app)/keys/[id]/revoke', { id });
export const bucketKeyHref = (bucket: string) => resolve(`/(app)/keys/new?bucket=${q(bucket)}`);
export const bucketConnectHref = (bucket: string) =>
	resolve('/(app)/buckets/[bucket]/connect', { bucket });
export const deleteFilesAction = (bucket: string) =>
	resolve('/(app)/buckets/[bucket]/delete-files', { bucket });
export const bucketPageHref = (bucket: string, prefix: string, cursor: string) =>
	resolve(`/(app)/buckets/[bucket]?${prefix ? `prefix=${q(prefix)}&` : ''}cursor=${q(cursor)}`, {
		bucket
	});
export const stopUploadsAction = (bucket: string) =>
	resolve('/(app)/buckets/[bucket]/stop-uploads', { bucket });
