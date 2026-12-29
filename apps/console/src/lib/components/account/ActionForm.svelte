<script lang="ts">
	import { applyAction, enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { page } from '$app/state';
	import { enhanceOnce, focusFirstInvalid, showSecret } from '#lib/forms.js';
	import type { Snippet } from 'svelte';
	import type { ShownProblem } from '#lib/types.js';
	import ProblemNotice from '../ProblemNotice.svelte';
	import { keptCodes } from './kept-codes.js';

	let {
		action,
		csrf,
		result,
		invalidateAll = true,
		children,
		styled = true
	}: {
		action?: string;
		csrf?: string;
		result?: { field?: string; problem?: ShownProblem } | null;
		invalidateAll?: boolean;
		children: Snippet;
		styled?: boolean;
	} = $props();

	const codes = keptCodes();
	/** `?/renamePasskey&…` posts to the action `renamePasskey`. */
	const actionName = (url: URL) => url.search.slice(2).split('&', 1)[0]!;
	const bringsCodes = new Set(['totpConfirm', 'recovery']);

	type Outcome = Parameters<Exclude<Awaited<ReturnType<SubmitFunction>>, void>>[0];
	async function settle({ update, result }: Outcome, name: string, sent: FormData) {
		if (codes?.shown && result.type === 'error') {
			// The error page would replace the codes, so the form says what went wrong.
			const { message, hint } = result.error;
			await applyAction({
				type: 'failure',
				status: result.status ?? 500,
				location: location.href,
				data: { section: name, confirming: name === 'totpConfirm', problem: { message, hint } }
			});
			if (!refusedBefore(result.status)) codes.unsure(name);
			return;
		}
		const done =
			result.type === 'success' ||
			(result.type === 'redirect' &&
				new URL(result.location, location.href).pathname === page.url.pathname);
		if (codes?.held && done) {
			codes.changed(name, sent, result.type === 'success' ? result.data : undefined);
		}
		const once =
			result.type === 'success' &&
			(!invalidateAll || Boolean(result.data?.codes) || Boolean(codes?.held));
		if (once) {
			if (codes?.held) await update({ reset: false, invalidateAll: false, navigate: false });
			else await showSecret(update);
		} else if (codes?.held && result.type === 'failure') {
			// SvelteKit reads the page after a refused form too, and leaves an address with a query for
			// the one the form posts to. That navigation would be held and take the message with it.
			codes.readLater();
			await update({ reset: false, invalidateAll: false, navigate: false });
		} else await update({ reset: false, invalidateAll });
		if (result.type === 'failure' && !refusedBefore(result.status)) codes?.unsure(name);
	}
	/** A 4xx answer means that nothing was changed. After any other error it may have been. */
	const refusedBefore = (status = 0) => status >= 400 && status < 500;
</script>

<form
	method="POST"
	{action}
	class:form={styled}
	use:enhance={enhanceOnce(({ action: url, formData, formElement }) => {
		const name = actionName(url);
		const release = bringsCodes.has(name) ? codes?.hold() : undefined;
		return async (outcome) => {
			try {
				await settle(outcome, name, formData);
				if (outcome.result.type === 'failure') await focusFirstInvalid(formElement);
			} finally {
				release?.();
			}
		};
	})}
>
	{#if csrf}<input type="hidden" name="_csrf" value={csrf} />{/if}
	{#if result?.problem && !result.field}<ProblemNotice problem={result.problem} />{/if}
	{@render children()}
</form>
