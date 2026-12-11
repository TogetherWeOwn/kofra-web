import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { ANNOUNCER_STYLE_HASH } from './csp.js';

const setsInlineStyle = (node: unknown): boolean => {
	if (Array.isArray(node)) return node.some(setsInlineStyle);
	if (typeof node !== 'object' || node === null) return false;
	const { type, name } = node as { type?: unknown; name?: unknown };
	if (type === 'StyleDirective' || (type === 'Attribute' && name === 'style')) return true;
	return Object.entries(node).some(([key, value]) => key !== 'metadata' && setsInlineStyle(value));
};

describe('CSP style hash', () => {
	it('matches the route announcer style of the installed framework', () => {
		const require = createRequire(import.meta.url);
		const kit = path.dirname(require.resolve('@sveltejs/kit/package.json'));
		const root = readFileSync(path.join(kit, 'src/runtime/components/root.svelte'), 'utf8');
		const styles = [...root.matchAll(/style="([^"]+)"/g)].map((m) => m[1]!);
		expect(styles).toHaveLength(1);
		expect(`sha256-${createHash('sha256').update(styles[0]!).digest('base64')}`).toBe(
			ANNOUNCER_STYLE_HASH
		);
	});
});

describe('CSP inline styles', () => {
	it('no console markup sets an inline style', () => {
		const src = fileURLToPath(new URL('..', import.meta.url));
		const markup = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
			(file) => file.endsWith('.svelte') || file === 'app.html'
		);
		const inline = markup.filter((file) =>
			setsInlineStyle(parse(readFileSync(path.join(src, file), 'utf8'), { modern: true }).fragment)
		);
		expect(
			inline,
			'The CSP blocks inline styles in the built Worker. Move them to a class in a stylesheet.'
		).toEqual([]);
	});
});
