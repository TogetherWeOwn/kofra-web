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

const rawHtml = (node: unknown): { start: number; end: number }[] => {
	if (Array.isArray(node)) return node.flatMap(rawHtml);
	if (typeof node !== 'object' || node === null) return [];
	const { type, expression } = node as {
		type?: unknown;
		expression?: { start: number; end: number };
	};
	if (type === 'HtmlTag' && expression) return [expression];
	return Object.entries(node).flatMap(([key, value]) => (key === 'metadata' ? [] : rawHtml(value)));
};

const src = fileURLToPath(new URL('..', import.meta.url));
const markup = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
	(file) => file.endsWith('.svelte') || file === 'app.html'
);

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

describe('CSP form-action', () => {
	it('lets forms post only to the console and to Stripe Checkout and its billing portal', () => {
		const config = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8');
		const formAction = /'form-action':\s*\[([^\]]*)\]/.exec(config)?.[1];
		expect(formAction?.split(',').map((s) => s.trim())).toEqual([
			"'self'",
			"'https://checkout.stripe.com'",
			"'https://billing.stripe.com'"
		]);
	});
});

describe('CSP inline styles', () => {
	it('no console markup sets an inline style', () => {
		const inline = markup.filter((file) =>
			setsInlineStyle(parse(readFileSync(path.join(src, file), 'utf8'), { modern: true }).fragment)
		);
		expect(
			inline,
			'The CSP blocks inline styles in the built Worker. Move them to a class in a stylesheet.'
		).toEqual([]);
	});
});

describe('raw HTML', () => {
	it('renders raw HTML only for the QR code the server draws', () => {
		const raw = markup.flatMap((file) => {
			const text = readFileSync(path.join(src, file), 'utf8');
			return rawHtml(parse(text, { modern: true }).fragment).map(
				(e) => `${file}: ${text.slice(e.start, e.end)}`
			);
		});
		expect(raw).toEqual(['lib/components/account/TwoStep.svelte: result.qr']);
	});
});
