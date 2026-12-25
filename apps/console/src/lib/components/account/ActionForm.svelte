<script lang="ts">
	import { enhance } from '$app/forms';
	import { editableFormEntries, focusFirstInvalid, sameFormEntries } from '#lib/forms.js';
	import { tick, type Snippet } from 'svelte';
	import type { ShownProblem } from '#lib/types.js';
	import ProblemNotice from '../ProblemNotice.svelte';

	let {
		action,
		csrf,
		result,
		invalidateAll = true,
		reset = false,
		children,
		styled = true
	}: {
		action?: string;
		csrf?: string;
		result?: { field?: string; problem?: ShownProblem } | null;
		invalidateAll?: boolean;
		reset?: boolean;
		children: Snippet;
		styled?: boolean;
	} = $props();
	let sending = false;
</script>

<form
	method="POST"
	{action}
	class:form={styled}
	use:enhance={({ formElement, cancel }) => {
		if (sending) return cancel();
		sending = true;
		const submitted = reset ? editableFormEntries(formElement) : null;
		return async ({ update, result }) => {
			await update({ reset: false, invalidateAll }).finally(() => (sending = false));
			if (result.type === 'success' && submitted) {
				await tick();
				if (sameFormEntries(submitted, editableFormEntries(formElement))) {
					HTMLFormElement.prototype.reset.call(formElement);
				}
			}
			if (result.type === 'failure') await focusFirstInvalid(formElement);
		};
	}}
>
	{#if csrf}<input type="hidden" name="_csrf" value={csrf} />{/if}
	{#if result?.problem && !result.field}<ProblemNotice problem={result.problem} />{/if}
	{@render children()}
</form>
