import type { SubmitFunction } from '$app/forms';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, type AST } from 'svelte/compiler';
import { describe, expect, it, vi } from 'vitest';
import { enhanceOnce, submitOnce } from './forms.js';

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

const fakeForm = (method: unknown = 'post', attrMethod?: string) => {
	const attrs = new Map<string, string>();
	const button = {
		setAttribute: (name: string, value: string) => void attrs.set(name, value),
		removeAttribute: (name: string) => void attrs.delete(name)
	};
	return {
		method,
		attrs,
		getAttribute: (name: string) => (name === 'method' ? (attrMethod ?? null) : null),
		querySelectorAll: () => [button]
	};
};

function fakes() {
	const document = target();
	const window = target();
	const stop = submitOnce(document as unknown as Document, window as unknown as Window);
	const submit = (
		from: ReturnType<typeof fakeForm>,
		defaultPrevented = false,
		submitter?: { getAttribute: (name: string) => string | null }
	) => {
		let prevented = false;
		document.listeners.get('submit')?.({
			target: from,
			submitter: submitter ?? null,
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

	it('guards POST forms even when an input shadows form.method or submitter sets formmethod', () => {
		const t = fakes();
		const clobbered = fakeForm({ tagName: 'INPUT' }, 'POST');
		expect(t.submit(clobbered)).toBe(false);
		expect(clobbered.attrs.get('aria-disabled')).toBe('true');
		expect(t.submit(clobbered)).toBe(true);

		const getWithPostSubmitter = fakeForm('get', 'GET');
		const postSubmitter = {
			getAttribute: (name: string) => (name === 'formmethod' ? 'POST' : null)
		};
		expect(t.submit(getWithPostSubmitter, false, postSubmitter)).toBe(false);
		expect(t.submit(getWithPostSubmitter, false, postSubmitter)).toBe(true);

		const postWithGetSubmitter = fakeForm('post', 'POST');
		const getSubmitter = { getAttribute: (name: string) => (name === 'formmethod' ? 'GET' : null) };
		expect(t.submit(postWithGetSubmitter, false, getSubmitter)).toBe(false);
		expect(t.submit(postWithGetSubmitter, false, getSubmitter)).toBe(false);
	});
});

type SubmitInput = Parameters<SubmitFunction>[0];
type SubmitCallback = Exclude<Awaited<ReturnType<SubmitFunction>>, void>;
type SubmitOutcome = Parameters<SubmitCallback>[0];

function enhanceHarness(fn: SubmitFunction) {
	return async (
		formElement: ReturnType<typeof fakeForm>,
		outcome?: Partial<SubmitOutcome>
	): Promise<{
		cancelled: boolean;
		controller: AbortController;
		finish: () => Promise<void>;
	}> => {
		let cancelled = false;
		const controller = new AbortController();
		const after = await fn({
			action: new URL('https://console.example/tokens/new?roll=tok_1'),
			formData: new FormData(),
			formElement: formElement as unknown as HTMLFormElement,
			controller,
			submitter: null,
			cancel: () => (cancelled = true)
		} as SubmitInput);
		const update = outcome?.update ?? vi.fn(async () => {});
		return {
			cancelled,
			controller,
			finish: async () => {
				if (after)
					await after({
						action: new URL('https://console.example/tokens/new?roll=tok_1'),
						formData: new FormData(),
						formElement: formElement as unknown as HTMLFormElement,
						result: outcome?.result ?? {
							type: 'success',
							status: 200,
							location: '/tokens/new?roll=tok_1',
							data: {}
						},
						update
					} as SubmitOutcome);
			}
		};
	};
}

describe('enhanceOnce', () => {
	it('cancels repeats while in flight, marks controls aria-disabled, and keeps the first result', async () => {
		const seen: string[] = [];
		const guarded = enhanceOnce(() => async ({ update, result }) => {
			await update({ reset: false, invalidateAll: false });
			if (result.type === 'success') seen.push(String(result.data?.token ?? ''));
		});
		const run = enhanceHarness(guarded);
		const [form, other] = [fakeForm(), fakeForm()];

		const first = await run(form, {
			result: {
				type: 'success',
				status: 200,
				location: '/tokens/new?roll=tok_1',
				data: { token: 'kofra_tok_synthetic_1' }
			}
		});
		expect(first.cancelled).toBe(false);
		expect(form.attrs.get('aria-disabled')).toBe('true');

		const duplicate = await run(form, {
			result: { type: 'error', status: 404, error: { message: 'Not found', status: 404 } }
		});
		expect(duplicate.cancelled).toBe(true);

		const independent = await run(other);
		expect(independent.cancelled).toBe(false);

		await first.finish();
		expect(form.attrs.has('aria-disabled')).toBe(false);
		expect(seen).toEqual(['kofra_tok_synthetic_1']);
		await independent.finish();
		expect(other.attrs.has('aria-disabled')).toBe(false);
	});

	it('unlocks and allows retry after a failure response or a rejected update', async () => {
		const outcomes: string[] = [];
		const guarded = enhanceOnce(() => async ({ update, result }) => {
			await update({ reset: false, invalidateAll: false });
			outcomes.push(result.type);
		});
		const run = enhanceHarness(guarded);
		const form = fakeForm();

		const failed = await run(form, {
			result: {
				type: 'failure',
				status: 429,
				location: '/tokens/new?roll=tok_1',
				data: { problem: { message: 'Too many requests.' } }
			}
		});
		expect(failed.cancelled).toBe(false);
		await failed.finish();
		expect(form.attrs.has('aria-disabled')).toBe(false);

		const thrown = await run(form, {
			update: async () => {
				throw new Error('network reset');
			}
		});
		expect(thrown.cancelled).toBe(false);
		await expect(thrown.finish()).rejects.toThrow('network reset');
		expect(form.attrs.has('aria-disabled')).toBe(false);

		const retry = await run(form, {
			result: {
				type: 'success',
				status: 200,
				location: '/tokens/new?roll=tok_1',
				data: { token: 'kofra_tok_synthetic_2' }
			}
		});
		expect(retry.cancelled).toBe(false);
		await retry.finish();
		expect(outcomes).toEqual(['failure', 'success']);
	});

	it('unlocks when the inner handler cancels, throws, or the controller aborts', async () => {
		const form = fakeForm();

		const innerCancel = enhanceHarness(
			enhanceOnce(({ cancel }) => {
				cancel();
			})
		);
		const cancelled = await innerCancel(form);
		expect(cancelled.cancelled).toBe(true);
		expect(form.attrs.has('aria-disabled')).toBe(false);

		const innerThrow = enhanceHarness(
			enhanceOnce(() => {
				throw new Error('bad input');
			})
		);
		await expect(innerThrow(form)).rejects.toThrow('bad input');
		expect(form.attrs.has('aria-disabled')).toBe(false);

		const defaultUpdate = vi.fn(async () => {});
		const bare = enhanceHarness(enhanceOnce());
		const aborted = await bare(form);
		expect(aborted.cancelled).toBe(false);
		expect(form.attrs.get('aria-disabled')).toBe('true');
		aborted.controller.abort();
		expect(form.attrs.has('aria-disabled')).toBe(false);

		const retry = await bare(form, { update: defaultUpdate });
		expect(retry.cancelled).toBe(false);
		await retry.finish();
		expect(defaultUpdate).toHaveBeenCalledTimes(1);
		expect(form.attrs.has('aria-disabled')).toBe(false);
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
