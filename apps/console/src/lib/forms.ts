import { tick } from 'svelte';

export async function focusFirstInvalid(root: Pick<ParentNode, 'querySelector'> = document) {
	await tick();
	root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

/**
 * A second submit makes the browser drop the first answer and show the second; on the paid path
 * only the first holds the key's secret or the Stripe redirect. Buttons are marked aria-disabled,
 * not disabled: Firefox keeps `disabled` through a reload, which would leave the form dead.
 */
export function submitOnce(form: HTMLFormElement, restore: Window = window) {
	let sent = false;
	const buttons = () => [...form.querySelectorAll('button[type="submit"], button:not([type])')];
	const submit = (event: Event) => {
		if (sent) {
			event.preventDefault();
			return;
		}
		sent = true;
		for (const button of buttons()) button.setAttribute('aria-disabled', 'true');
	};
	const show = (event: Event) => {
		if (!(event as PageTransitionEvent).persisted) return;
		sent = false;
		for (const button of buttons()) button.removeAttribute('aria-disabled');
	};
	form.addEventListener('submit', submit);
	restore.addEventListener('pageshow', show);
	return () => {
		form.removeEventListener('submit', submit);
		restore.removeEventListener('pageshow', show);
	};
}
