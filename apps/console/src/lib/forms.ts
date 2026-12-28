import type { SubmitFunction } from '$app/forms';
import { invalidate } from '$app/navigation';
import { tick } from 'svelte';

export async function focusFirstInvalid(root: Pick<ParentNode, 'querySelector'> = document) {
	await tick();
	root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
}

type Update = (options: {
	reset: boolean;
	invalidateAll: boolean;
	navigate: boolean;
}) => Promise<void>;

/** The filter matches no data: this drops what was loaded ahead on hover and requests nothing. */
export const dropLoadedAhead = () => invalidate(() => false, true);

/**
 * Shows an answer whose secret exists nowhere else. Nothing is read, because a read that fails would
 * replace the secret with the error page. A page that was loaded ahead on hover is older than this
 * change, so it is dropped and the next click reads it again.
 */
export async function showSecret(update: Update) {
	await dropLoadedAhead();
	await update({ reset: false, invalidateAll: false, navigate: false });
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
