import type { SubmitFunction } from '$app/forms';
import { tick } from 'svelte';

export async function focusFirstInvalid(root: Pick<ParentNode, 'querySelector'> = document) {
	await tick();
	root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

const buttons = (form: HTMLFormElement) =>
	form.querySelectorAll(
		'button[type="submit"], button:not([type]), button[type=""], input[type="submit"]'
	);

/**
 * Mark submit controls aria-disabled rather than disabled because Firefox preserves `disabled`
 * across reloads, which would leave a form stuck after navigation or reload.
 */
const setBusy = (form: HTMLFormElement, busy: boolean) => {
	for (const button of buttons(form))
		if (busy) button.setAttribute('aria-disabled', 'true');
		else button.removeAttribute('aria-disabled');
};

const postMethod = (form: HTMLFormElement, submitter: HTMLElement | null) => {
	const raw =
		submitter?.getAttribute?.('formmethod') ??
		form.getAttribute?.('method') ??
		(typeof form.method === 'string' ? form.method : '');
	return raw.toLowerCase() === 'post';
};

export function submitOnce(root: Document = document, restore: Window = window) {
	const sent = new Set<HTMLFormElement>();
	const submit = (event: SubmitEvent) => {
		const form = event.target as HTMLFormElement;
		if (event.defaultPrevented || !postMethod(form, event.submitter)) return;
		if (sent.has(form)) {
			event.preventDefault();
			return;
		}
		sent.add(form);
		setBusy(form, true);
	};
	const show = (event: PageTransitionEvent) => {
		if (!event.persisted) return;
		for (const form of sent) setBusy(form, false);
		sent.clear();
	};
	root.addEventListener('submit', submit);
	restore.addEventListener('pageshow', show);
	return () => {
		root.removeEventListener('submit', submit);
		restore.removeEventListener('pageshow', show);
	};
}

const enhancedSending = new WeakSet<HTMLFormElement>();

export function enhanceOnce<
	Success extends Record<string, unknown> | undefined = Record<string, unknown>,
	Failure extends Record<string, unknown> | undefined = Record<string, unknown>
>(submit?: SubmitFunction<Success, Failure>): SubmitFunction<Success, Failure> {
	return async (input) => {
		const { formElement, cancel, controller } = input;
		if (enhancedSending.has(formElement)) {
			cancel();
			return;
		}
		enhancedSending.add(formElement);
		setBusy(formElement, true);
		const release = () => {
			enhancedSending.delete(formElement);
			setBusy(formElement, false);
		};
		controller.signal.addEventListener('abort', release, { once: true });
		let cancelled = false;
		let after: Awaited<ReturnType<SubmitFunction<Success, Failure>>>;
		try {
			after = await submit?.({
				...input,
				cancel: () => {
					cancelled = true;
					cancel();
				}
			});
		} catch (error) {
			controller.signal.removeEventListener('abort', release);
			release();
			throw error;
		}
		if (cancelled) {
			controller.signal.removeEventListener('abort', release);
			release();
			return;
		}
		return async (outcome) => {
			controller.signal.removeEventListener('abort', release);
			try {
				if (after) await after(outcome);
				else await outcome.update();
			} finally {
				release();
			}
		};
	};
}

/**
 * Whether this page still loads. A reload that fails puts the error page in place of the page, so
 * ask first when the page holds something that is shown only once.
 */
export const pageLoads = () =>
	fetch(location.href, { redirect: 'manual' }).then(
		(response) => response.ok,
		() => false
	);
