import { tick } from 'svelte';

/**
 * After a refused submission, moves focus to the first field marked invalid, so keyboard
 * and screen-reader users land on the error (its text is tied to the field). A refusal not
 * tied to a field shows in a notice that announces itself (role="alert").
 */
export async function focusFirstInvalid(root: Pick<ParentNode, 'querySelector'> = document) {
	await tick();
	root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

/**
 * Sends a plain (not enhanced) form once. A second click or Enter while the first request is
 * still running makes the browser drop the first answer and show the second, and for the paid
 * path's forms the first answer is the only one that holds the new access key's secret or the
 * Stripe redirect. The second answer is a replay without the secret, or "already in progress".
 *
 * Buttons are marked aria-disabled, not disabled: Firefox keeps `disabled` through a reload,
 * which would leave the form dead. A page restored from the back/forward cache (back from
 * Stripe, for example) starts again, so the form works a second time.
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
