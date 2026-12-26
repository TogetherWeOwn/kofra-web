<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import type { ShownProblem } from '#lib/types.js';
	import CopyField from '../CopyField.svelte';

	type TextFieldType = 'text' | 'email' | 'password' | 'search' | 'tel' | 'url';

	let {
		name,
		label,
		id = name,
		type,
		hint,
		result,
		required = true,
		defaultValue = '',
		autocomplete,
		inputmode,
		minlength
	}: {
		name: string;
		label: string;
		id?: string;
		type?: TextFieldType;
		hint?: string;
		result?: { field?: string; problem?: ShownProblem } | null;
		required?: boolean;
		defaultValue?: string;
		autocomplete?: HTMLInputAttributes['autocomplete'];
		inputmode?: HTMLInputAttributes['inputmode'];
		minlength?: HTMLInputAttributes['minlength'];
	} = $props();
	const problem = $derived(result?.field === name ? result?.problem : undefined);
	const described = $derived(
		[hint && `${id}-hint`, problem && `${id}-error`].filter(Boolean).join(' ')
	);
</script>

<div class="field">
	<label for={id}>{label}</label>
	<input
		class="input"
		{id}
		{name}
		{type}
		{required}
		{defaultValue}
		{autocomplete}
		{inputmode}
		{minlength}
		aria-invalid={problem ? 'true' : undefined}
		aria-describedby={described || undefined}
	/>
	{#if hint}<p class="help" id="{id}-hint">{hint}</p>{/if}
	{#if problem}
		<p class="err" id="{id}-error">{problem.message}</p>
		<CopyField value={problem.requestId} />
	{/if}
</div>
