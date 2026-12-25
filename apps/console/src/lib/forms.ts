import { tick } from 'svelte';

export async function focusFirstInvalid(root: Pick<ParentNode, 'querySelector'> = document) {
	await tick();
	root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

export function editableFormEntries(form: HTMLFormElement) {
	return [...new FormData(form).entries()].filter(([name]) => name !== '_csrf');
}

export function sameFormEntries(
	a: ReadonlyArray<readonly [string, FormDataEntryValue]>,
	b: ReadonlyArray<readonly [string, FormDataEntryValue]>
) {
	return (
		a.length === b.length &&
		a.every(([name, value], index) => {
			const other = b[index];
			return other !== undefined && other[0] === name && other[1] === value;
		})
	);
}

const buttons = (form: HTMLFormElement) =>
	form.querySelectorAll('button[type="submit"], button:not([type])');

/**
 * A repeat submit makes the browser drop the first answer and show the second; only the first can
 * hold a key's secret or the Stripe redirect. This covers every plain form; `use:enhance` forms
 * stop the browser's post and guard themselves. Buttons are marked aria-disabled, not disabled:
 * Firefox keeps `disabled` through a reload, which would leave the form dead.
 */
export function submitOnce(root: Document = document, restore: Window = window) {
	const sent = new Set<HTMLFormElement>();
	const submit = (event: SubmitEvent) => {
		const form = event.target as HTMLFormElement;
		if (event.defaultPrevented || form.method !== 'post') return;
		if (sent.has(form)) {
			event.preventDefault();
			return;
		}
		sent.add(form);
		for (const button of buttons(form)) button.setAttribute('aria-disabled', 'true');
	};
	const show = (event: PageTransitionEvent) => {
		if (!event.persisted) return;
		for (const form of sent)
			for (const button of buttons(form)) button.removeAttribute('aria-disabled');
		sent.clear();
	};
	root.addEventListener('submit', submit);
	restore.addEventListener('pageshow', show);
	return () => {
		root.removeEventListener('submit', submit);
		restore.removeEventListener('pageshow', show);
	};
}
