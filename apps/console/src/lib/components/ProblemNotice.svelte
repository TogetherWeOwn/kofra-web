<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Notice from './Notice.svelte';
	import CopyField from './CopyField.svelte';
	import type { ShownProblem } from '#lib/types.js';

	let { problem, title = 'That did not work' }: { problem: ShownProblem; title?: string } =
		$props();
	const billingRecovery = $derived(
		problem.code === 'account_read_only' &&
			page.data.mode === 'live' &&
			page.data.ws?.features.billing &&
			page.route.id !== '/(app)/billing'
	);
</script>

<Notice tone="danger" {title} live>
	<p>{problem.message}</p>
	{#if billingRecovery}
		<p>
			Open <a href={resolve('/(app)/billing')}>Billing</a> to check your plan and payment status.
		</p>
	{:else if problem.hint}
		<p class="muted">{problem.hint}</p>
	{/if}
	<CopyField value={problem.requestId} />
</Notice>
