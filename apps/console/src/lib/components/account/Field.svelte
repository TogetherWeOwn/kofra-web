<script lang="ts">
	import { untrack } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import type { ShownProblem } from '#lib/types.js';
	import CopyField from '../CopyField.svelte';

	let {
		name,
		label,
		id = name,
		hint,
		result,
		required = true,
		value,
		defaultValue = value,
		...attrs
	}: HTMLInputAttributes & {
		name: string;
		label: string;
		hint?: string;
		result?: { field?: string; problem?: ShownProblem } | null;
	} = $props();
	let input: HTMLInputElement;
	let shown = untrack(() => value);
	// `value={…}` on the input would also write while hydrating, over what was already typed.
	$effect(() => {
		if (value !== shown) input.value = shown = value;
	});
	const problem = $derived(result?.field === name ? result?.problem : undefined);
	const described = $derived(
		[hint && `${id}-hint`, problem && `${id}-error`].filter(Boolean).join(' ')
	);
</script>

<div class="field">
	<label for={id}>{label}</label>
	<input
		bind:this={input}
		class="input"
		{id}
		{name}
		{required}
		{defaultValue}
		{...attrs}
		aria-invalid={problem ? 'true' : undefined}
		aria-describedby={described || undefined}
	/>
	{#if hint}<p class="help" id="{id}-hint">{hint}</p>{/if}
	{#if problem}
		<p class="err" id="{id}-error">{problem.message}</p>
		<CopyField value={problem.requestId} />
	{/if}
</div>
