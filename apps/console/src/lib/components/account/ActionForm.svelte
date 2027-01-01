<script lang="ts">
	import { applyAction, enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { page } from '$app/state';
	import { enhanceOnce, focusFirstInvalid, showSecret } from '#lib/forms.js';
	import type { Snippet } from 'svelte';
	import type { ShownProblem } from '#lib/types.js';
	import ProblemNotice from '../ProblemNotice.svelte';
	import { keptCodes, removesFactor } from './kept-codes.js';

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
	async function settle(
		{ update, result }: Outcome,
		name: string,
		sent: FormData,
		checkRemoval?: () => boolean
	) {
		if (result.type === 'error') {
			// For a pre-action HTTP refusal, SvelteKit puts the status in the error body.
			const status =
				result.status ??
				('status' in result.error && typeof result.error.status === 'number'
					? result.error.status
					: 500);
			if (codes?.shown) {
				// The error page would replace the codes, so the form says what went wrong.
				const { message, hint } = result.error;
				await applyAction({
					type: 'failure',
					status,
					location: location.href,
					data: { section: name, confirming: name === 'totpConfirm', problem: { message, hint } }
				});
				if (!refusedBefore(status)) codes.unsure(name);
				return;
			}
			if (!refusedBefore(status)) codes?.unsure(name);
		}
		const done =
			result.type === 'success' ||
			(result.type === 'redirect' &&
				new URL(result.location, location.href).pathname === page.url.pathname);
		if (done && (codes?.held || removesFactor(name))) {
			const overlapped = removesFactor(name) ? (checkRemoval?.() ?? false) : false;
			codes?.changed(name, sent, result.type === 'success' ? result.data : undefined, overlapped);
		}
		if (result.type === 'success' && typeof result.data?.factorRemovalLocation === 'string') {
			await applyAction({
				type: 'redirect',
				status: 303,
				location: result.data.factorRemovalLocation
			});
			return;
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
		if (codes && removesFactor(name)) formData.set('stay', '1');
		const checkRemoval = removesFactor(name) ? codes?.startRemoval() : undefined;
		const accept = bringsCodes.has(name) ? codes?.start(name === 'recovery') : undefined;
		const release = bringsCodes.has(name) ? codes?.hold() : undefined;
		return async (outcome) => {
			try {
				const list = outcome.result.type === 'success' ? outcome.result.data?.codes : undefined;
				if (accept && Array.isArray(list)) {
					if (!accept()) {
						codes?.readLater();
						return;
					}
					codes?.reveal(name === 'recovery' ? 'recovery' : 'totpConfirm', list);
				}
				await settle(outcome, name, formData, checkRemoval);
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
