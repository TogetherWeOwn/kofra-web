import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, type AST } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { submitOnce } from './forms.js';

function fakes() {
	const listeners = new Map<string, (event: Event) => void>();
	const target = () => ({
		addEventListener: (type: string, fn: (event: Event) => void) => void listeners.set(type, fn),
		removeEventListener: (type: string, fn: (event: Event) => void) =>
			void (listeners.get(type) === fn && listeners.delete(type))
	});
	const attrs = new Map<string, string>();
	const button = {
		setAttribute: (name: string, value: string) => void attrs.set(name, value),
		removeAttribute: (name: string) => void attrs.delete(name)
	};
	const form = { ...target(), querySelectorAll: () => [button] };
	const win = new Map<string, (event: Event) => void>();
	const window = {
		addEventListener: (type: string, fn: (event: Event) => void) => void win.set(type, fn),
		removeEventListener: (type: string, fn: (event: Event) => void) =>
			void (win.get(type) === fn && win.delete(type))
	};
	const submit = () => {
		let prevented = false;
		listeners.get('submit')?.({ preventDefault: () => (prevented = true) } as unknown as Event);
		return prevented;
	};
	return { form, window, attrs, listeners, win, submit };
}

describe('submitOnce', () => {
	it('lets the first submission through and stops the repeats', () => {
		const t = fakes();
		submitOnce(t.form as unknown as HTMLFormElement, t.window as unknown as Window);
		expect(t.submit()).toBe(false);
		expect(t.attrs.get('aria-disabled')).toBe('true');
		expect(t.submit()).toBe(true);
		expect(t.submit()).toBe(true);
	});

	it('works again for a page restored from the back/forward cache', () => {
		const t = fakes();
		submitOnce(t.form as unknown as HTMLFormElement, t.window as unknown as Window);
		t.submit();
		t.win.get('pageshow')?.({ persisted: false } as unknown as Event);
		expect(t.submit()).toBe(true);
		t.win.get('pageshow')?.({ persisted: true } as unknown as Event);
		expect(t.attrs.has('aria-disabled')).toBe(false);
		expect(t.submit()).toBe(false);
	});

	it('removes its listeners', () => {
		const t = fakes();
		const stop = submitOnce(t.form as unknown as HTMLFormElement, t.window as unknown as Window);
		stop();
		expect(t.listeners.size + t.win.size).toBe(0);
	});
});

const UNTYPED = new Set(['hidden', 'checkbox', 'radio']);

const resetInputs = (node: unknown): number[] => {
	if (Array.isArray(node)) return node.flatMap(resetInputs);
	if (typeof node !== 'object' || node === null) return [];
	const element = node as Partial<AST.RegularElement>;
	if (element.type === 'RegularElement' && element.name === 'input') {
		const attribute = (name: string) =>
			element.attributes!.find((a): a is AST.Attribute => a.type === 'Attribute' && a.name === name)
				?.value;
		const [type] = [attribute('type')].flat();
		const [value] = [attribute('value')].flat();
		const typed = !(typeof type === 'object' && type.type === 'Text' && UNTYPED.has(type.data));
		return typed && typeof value === 'object' && value.type === 'ExpressionTag'
			? [value.start]
			: [];
	}
	return Object.entries(node).flatMap(([key, value]) =>
		key === 'metadata' ? [] : resetInputs(value)
	);
};

describe('text typed before the page is interactive', () => {
	it('is not reset by an input that hydrates with value={…}', () => {
		const src = fileURLToPath(new URL('..', import.meta.url));
		const reset = readdirSync(src, { recursive: true, encoding: 'utf8' })
			.filter((file) => file.endsWith('.svelte'))
			.flatMap((file) => {
				const text = readFileSync(path.join(src, file), 'utf8');
				return resetInputs(parse(text, { modern: true }).fragment).map(
					(start) => `${file}:${text.slice(0, start).split('\n').length}`
				);
			});
		expect(
			reset,
			'Hydration writes value={…} over what the customer has typed. Use defaultValue={…}.'
		).toEqual([]);
	});
});
