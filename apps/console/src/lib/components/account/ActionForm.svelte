<script lang="ts">
	import { enhance } from '$app/forms';
	import { enhanceOnce, focusFirstInvalid, showSecret } from '#lib/forms.js';
	import type { Snippet } from 'svelte';
	import type { ShownProblem } from '#lib/types.js';
	import ProblemNotice from '../ProblemNotice.svelte';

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
</script>

<form
	method="POST"
	{action}
	class:form={styled}
	use:enhance={enhanceOnce(({ formElement }) => async ({ update, result }) => {
		const once = result.type === 'success' && (!invalidateAll || Boolean(result.data?.codes));
		if (once) await showSecret(update);
		else await update({ reset: false, invalidateAll });
		if (result.type === 'failure') await focusFirstInvalid(formElement);
	})}
>
	{#if csrf}<input type="hidden" name="_csrf" value={csrf} />{/if}
	{#if result?.problem && !result.field}<ProblemNotice problem={result.problem} />{/if}
	{@render children()}
</form>
