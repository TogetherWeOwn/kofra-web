import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as icons from './icons.js';

/** The shapes the installed @lucide/svelte draws for an icon, read from its component source. */
function lucide(name: string): unknown {
	const entry = fileURLToPath(import.meta.resolve(`@lucide/svelte/icons/${name}`));
	// icons/<name>.js re-exports the component, which may be filed under the icon's newer name.
	const file = /from "\.\/([\w-]+\.svelte)"/.exec(readFileSync(entry, 'utf8'))?.[1] ?? '';
	const source = readFileSync(new URL(file, `file://${entry}`), 'utf8');
	const json = /__iconData = (\{.*\});/.exec(source)?.[1] ?? 'null';
	return (JSON.parse(json) as { node: unknown } | null)?.node;
}

describe('icons', () => {
	it.each(Object.entries(icons))('%s matches Lucide', (name, node) => {
		expect(node).toEqual(lucide(name.replace(/(?<=.)([A-Z0-9])/g, '-$1').toLowerCase()));
	});
});
