<script lang="ts">
	import { onDestroy } from 'svelte';
	import type { CopyRun } from '#lib/copy-run.svelte.js';
	import { bytes } from '#lib/format.js';

	let { run, size, doing, failed }: { run: CopyRun; size: number; doing: string; failed: string } =
		$props();
	const leave = () => run.leave();
	onDestroy(leave);
</script>

<svelte:window
	onbeforeunload={(e) => {
		if (run.busy) e.preventDefault();
	}}
	onpagehide={leave}
	onpageshow={(e) => {
		if (e.persisted && run.left) location.reload();
	}}
/>

{#if run.busy}
	<progress max={size || 1} value={run.sent || undefined} aria-label="Progress"></progress>
{/if}
<p role="status" class:err={run.failure !== null}>
	{#if run.busy}
		{doing}{run.sent ? `: ${bytes(run.sent)} of ${bytes(size)}` : ''}. Keep this page open.
	{:else if run.failure}
		{run.unsure ? 'Not confirmed' : failed}: {run.failure}
	{/if}
</p>

<style>
	progress {
		width: 100%;
		accent-color: var(--color-accent);
	}
</style>
