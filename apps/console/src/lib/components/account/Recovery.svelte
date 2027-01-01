<script lang="ts">
	import { Button } from '@kofra/ui';
	import type { ShownProblem } from '#lib/types.js';
	import ActionForm from './ActionForm.svelte';
	import RecoveryReveal from './RecoveryReveal.svelte';

	let {
		enabled,
		count,
		codes,
		csrf,
		result
	}: {
		enabled: boolean;
		count: number | null;
		codes: string[] | null;
		csrf?: string;
		result: { field?: string; problem?: ShownProblem } | null;
	} = $props();
</script>

<section class="card pad" aria-labelledby="recovery">
	<h2 id="recovery">Recovery codes</h2>
	<p>Use a recovery code if you lose access to your authenticator app or passkey.</p>
	{#if count !== null}<p>{count} left</p>{/if}
	{#if codes}<RecoveryReveal {codes} />{/if}
	{#if enabled}
		<ActionForm action="?/recovery" {csrf} {result}>
			<div class="actions"><Button type="submit">Create new codes</Button></div>
		</ActionForm>
	{/if}
</section>
