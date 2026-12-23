import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, type AST } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { submitOnce } from './forms.js';

type Listener = (event: Event) => void;

const target = () => {
	const listeners = new Map<string, Listener>();
	return {
		listeners,
		addEventListener: (type: string, fn: Listener) => void listeners.set(type, fn),
		removeEventListener: (type: string, fn: Listener) =>
			void (listeners.get(type) === fn && listeners.delete(type))
	};
};

const fakeForm = (method = 'post') => {
	const attrs = new Map<string, string>();
	const button = {
		setAttribute: (name: string, value: string) => void attrs.set(name, value),
		removeAttribute: (name: string) => void attrs.delete(name)
	};
	return { method, attrs, querySelectorAll: () => [button] };
};

function fakes() {
	const document = target();
	const window = target();
	const stop = submitOnce(document as unknown as Document, window as unknown as Window);
	const submit = (from: ReturnType<typeof fakeForm>, defaultPrevented = false) => {
		let prevented = false;
		document.listeners.get('submit')?.({
			target: from,
			defaultPrevented,
			preventDefault: () => (prevented = true)
		} as unknown as Event);
		return prevented;
	};
	const show = (persisted: boolean) =>
		window.listeners.get('pageshow')?.({ persisted } as unknown as Event);
	return { document, window, stop, submit, show };
}

describe('submitOnce', () => {
	it('lets the first submission of each form through and stops the repeats', () => {
		const t = fakes();
		const [form, other] = [fakeForm(), fakeForm()];
		expect(t.submit(form)).toBe(false);
		expect(form.attrs.get('aria-disabled')).toBe('true');
		expect(t.submit(form)).toBe(true);
		expect(t.submit(form)).toBe(true);
		expect(t.submit(other)).toBe(false);
	});

	it('leaves a submission that a handler stopped, and GET forms, alone', () => {
		const t = fakes();
		const [form, search] = [fakeForm(), fakeForm('get')];
		t.submit(form, true);
		expect(form.attrs.size).toBe(0);
		expect(t.submit(form)).toBe(false);
		t.submit(search);
		expect(t.submit(search)).toBe(false);
	});

	it('works again for a page restored from the back/forward cache', () => {
		const t = fakes();
		const form = fakeForm();
		t.submit(form);
		t.show(false);
		expect(t.submit(form)).toBe(true);
		t.show(true);
		expect(form.attrs.has('aria-disabled')).toBe(false);
		expect(t.submit(form)).toBe(false);
	});

	it('removes its listeners', () => {
		const t = fakes();
		t.stop();
		expect(t.document.listeners.size + t.window.listeners.size).toBe(0);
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
