import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, type AST } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';
import { sameFormEntries, submitOnce } from './forms.js';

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

describe('sameFormEntries', () => {
	it('matches identical entries and treats a trailing space as changed', () => {
		expect(sameFormEntries([['name', '  Alpha  ']], [['name', '  Alpha  ']])).toBe(true);
		expect(sameFormEntries([['name', 'Alpha']], [['name', 'Alpha ']])).toBe(false);
		expect(sameFormEntries([['name', 'Alpha']], [['name', 'Alpha Jo']])).toBe(false);
		expect(
			sameFormEntries(
				[['name', 'Alpha']],
				[
					['name', 'Alpha'],
					['extra', '1']
				]
			)
		).toBe(false);
	});
});

const UNTYPED = new Set(['hidden', 'checkbox', 'radio']);

const hasExpression = (value: AST.Attribute['value'] | undefined): boolean =>
	[value].flat().some((chunk) => typeof chunk === 'object' && chunk?.type === 'ExpressionTag');

const hasDynamicChild = (node: unknown): boolean => {
	if (Array.isArray(node)) return node.some(hasDynamicChild);
	if (typeof node !== 'object' || node === null) return false;
	const type = (node as { type?: string }).type;
	if (type === 'ExpressionTag') return true;
	return Object.entries(node).some(([key, value]) => key !== 'metadata' && hasDynamicChild(value));
};

const resetInputs = (node: unknown): number[] => {
	if (Array.isArray(node)) return node.flatMap(resetInputs);
	if (typeof node !== 'object' || node === null) return [];
	const element = node as Partial<AST.RegularElement>;
	if (element.type === 'RegularElement' && element.name === 'input') {
		const attrs = element.attributes ?? [];
		const typeAttr = attrs.find(
			(a): a is AST.Attribute => a.type === 'Attribute' && a.name.toLowerCase() === 'type'
		)?.value;
		const typeChunks = [typeAttr].flat();
		const untyped =
			typeChunks.length === 1 &&
			typeof typeChunks[0] === 'object' &&
			typeChunks[0]?.type === 'Text' &&
			UNTYPED.has(typeChunks[0].data.toLowerCase());
		if (untyped) return [];
		return attrs.flatMap((a) => {
			if (a.type === 'SpreadAttribute') return [a.start];
			if (a.type === 'Attribute' && a.name.toLowerCase() === 'value' && hasExpression(a.value))
				return [a.start];
			return [];
		});
	}
	if (element.type === 'RegularElement' && element.name === 'textarea') {
		const attrs = element.attributes ?? [];
		const attrHits = attrs.flatMap((a) => {
			if (a.type === 'SpreadAttribute') return [a.start];
			if (a.type === 'Attribute' && a.name.toLowerCase() === 'value' && hasExpression(a.value))
				return [a.start];
			return [];
		});
		const childHits = hasDynamicChild(element.fragment?.nodes) ? [element.start!] : [];
		return [...attrHits, ...childHits];
	}
	return Object.entries(node).flatMap(([key, value]) =>
		key === 'metadata' ? [] : resetInputs(value)
	);
};

const scanSvelte = (text: string) =>
	resetInputs(parse(text, { modern: true }).fragment).map(
		(start) => text.slice(0, start).split('\n').length
	);

describe('text typed before the page is interactive', () => {
	it.each([
		['expression value', '<script>let { v } = $props();</script><input value={v} />'],
		['shorthand value', '<script>let { value } = $props();</script><input {value} />'],
		['quoted expression value', '<script>let { v } = $props();</script><input value="{v}" />'],
		['interpolated value', '<script>let { v } = $props();</script><input value="k-{v}" />'],
		['uppercase VALUE', '<script>let { v } = $props();</script><input VALUE={v} />'],
		['spread attributes', '<script>let { ...a } = $props();</script><input {...a} />'],
		['textarea child expression', '<script>let { v } = $props();</script><textarea>{v}</textarea>'],
		[
			'textarea dynamic value',
			'<script>let { v } = $props();</script><textarea value={v}></textarea>'
		],
		[
			'textarea spread attributes',
			'<script>let { ...a } = $props();</script><textarea {...a}></textarea>'
		]
	])('refuses %s', (_label, source) => {
		expect(scanSvelte(source)).not.toEqual([]);
	});

	it.each([
		['defaultValue', '<script>let { v } = $props();</script><input defaultValue={v} />'],
		['static value', '<input value="literal" />'],
		['hidden input', '<script>let { v } = $props();</script><input type="hidden" value={v} />'],
		['uppercase hidden', '<script>let { v } = $props();</script><input type="HIDDEN" value={v} />'],
		['checkbox', '<script>let { v } = $props();</script><input type="checkbox" value={v} />'],
		['radio', '<script>let { v } = $props();</script><input type="radio" value={v} />'],
		[
			'textarea bind:value',
			'<script>let v = $state("");</script><textarea bind:value={v}></textarea>'
		]
	])('allows %s', (_label, source) => {
		expect(scanSvelte(source)).toEqual([]);
	});

	it('is not reset by an input or textarea that hydrates with a dynamic value', () => {
		const src = fileURLToPath(new URL('..', import.meta.url));
		const reset = readdirSync(src, { recursive: true, encoding: 'utf8' })
			.filter((file) => file.endsWith('.svelte'))
			.flatMap((file) => {
				const text = readFileSync(path.join(src, file), 'utf8');
				return scanSvelte(text).map((line) => `${file}:${line}`);
			});
		expect(
			reset,
			'Hydration writes dynamic value, spread attributes, or textarea child expressions over early typing. Use defaultValue={…} (or Field) on <input>, and bind:value={…} on <textarea>.'
		).toEqual([]);
	});
});
