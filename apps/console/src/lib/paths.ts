/** Most bytes in an object key (the S3 limit). */
export const MAX_KEY_BYTES = 1024;

const byteLength = (s: string) => new TextEncoder().encode(s).length;
const hasControl = (s: string) =>
	[...s].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);

export function validPrefix(prefix: string): boolean {
	if (prefix === '') return true;
	return (
		prefix.endsWith('/') &&
		!prefix.startsWith('/') &&
		!prefix.includes('//') &&
		byteLength(prefix) < MAX_KEY_BYTES &&
		!hasControl(prefix) &&
		!prefix.split('/').some((seg) => seg === '.' || seg === '..')
	);
}

export function validKey(key: string): boolean {
	return (
		key.length > 0 &&
		!key.startsWith('/') &&
		!key.endsWith('/') &&
		!key.includes('//') &&
		byteLength(key) <= MAX_KEY_BYTES &&
		!hasControl(key) &&
		!key.split('/').some((s) => s === '.' || s === '..')
	);
}

export function folderCrumbs(prefix: string): { name: string; prefix: string }[] {
	const parts = prefix.split('/').filter(Boolean);
	return parts.map((name, i) => ({ name, prefix: `${parts.slice(0, i + 1).join('/')}/` }));
}

export function uploadKey(prefix: string, relativePath: string): string {
	return `${prefix}${relativePath.replace(/^\/+/, '')}`;
}
