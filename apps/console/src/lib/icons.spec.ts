import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Snippet } from 'svelte';
import { parse } from 'svelte/compiler';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import Icon from './components/Icon.svelte';
import * as icons from './icons.js';

function lucide(name: string): unknown {
	const entry = fileURLToPath(import.meta.resolve(`@lucide/svelte/icons/${name}`));
	// icons/<name>.js re-exports the component, which may be filed under the icon's newer name.
	const file = /from "\.\/([\w-]+\.svelte)"/.exec(readFileSync(entry, 'utf8'))?.[1] ?? '';
	const source = readFileSync(new URL(file, `file://${entry}`), 'utf8');
	const json = /__iconData = (\{.*\});/.exec(source)?.[1] ?? 'null';
	return (JSON.parse(json) as { node: unknown } | null)?.node;
}

function drawn(icon: Snippet): unknown {
	const { fragment } = parse(render(Icon, { props: { icon } }).body, { modern: true });
	const svg = fragment.nodes.find((node) => node.type === 'RegularElement');
	return svg?.fragment.nodes
		.filter((node) => node.type === 'RegularElement')
		.map((node) => [
			node.name,
			Object.fromEntries(
				node.attributes
					.filter((attribute) => attribute.type === 'Attribute')
					.map(({ name, value }) => {
						const text = Array.isArray(value) ? value[0] : undefined;
						return [name, text?.type === 'Text' ? text.data : value];
					})
			)
		]);
}

describe('icons', () => {
	it.each(Object.entries(icons))('%s matches Lucide', (name, icon) => {
		expect(drawn(icon)).toEqual(lucide(name.replace(/(?<=.)([A-Z0-9])/g, '-$1').toLowerCase()));
	});
});
