import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Icon from './components/Icon.svelte';
import * as icons from './icons.js';

type IconNode = [tag: string, attrs: Record<string, string>][];

function lucide(name: string): string | undefined {
	const entry = fileURLToPath(import.meta.resolve(`@lucide/svelte/icons/${name}`));
	// icons/<name>.js re-exports the component, which may be filed under the icon's newer name.
	const file = /from "\.\/([\w-]+\.svelte)"/.exec(readFileSync(entry, 'utf8'))?.[1] ?? '';
	const source = readFileSync(new URL(file, `file://${entry}`), 'utf8');
	const json = /__iconData = (\{.*\});/.exec(source)?.[1] ?? 'null';
	return (JSON.parse(json) as { node: IconNode } | null)?.node
		.map(([tag, attrs]) => {
			const list = Object.entries(attrs).map(([key, value]) => ` ${key}="${value}"`);
			return `<${tag}${list.join('')}></${tag}>`;
		})
		.join('');
}

describe('icons', () => {
	it.each(Object.entries(icons))('%s matches Lucide', (name, icon) => {
		const svg = render(Icon, { props: { icon } }).body.replace(/<!--.*?-->/g, '');
		const file = name.replace(/(?<=.)([A-Z0-9])/g, '-$1').toLowerCase();
		expect(/<svg[^>]*>(.*)<\/svg>/s.exec(svg)?.[1]).toBe(lucide(file));
	});
});
