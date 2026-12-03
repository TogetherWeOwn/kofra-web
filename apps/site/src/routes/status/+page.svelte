<script lang="ts">
	import PageHead from '#lib/components/PageHead.svelte';
	import ProofBlocks from '#lib/components/ProofBlocks.svelte';
	import { services, statusLabels } from '#lib/service-status.js';
	import { pageTitle } from '#lib/site.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{pageTitle('Service status')}</title>
</svelte:head>

<PageHead heading="Service status" />

<div class="wrap status">
	{#if data.update}
		<p class="muted">
			Last published
			<time datetime={data.update.updatedAt}>
				{data.update.updatedAt.slice(0, 10)}
				{data.update.updatedAt.slice(11, 16)} UTC
			</time>
		</p>
	{:else}
		<p>No status update is available yet.</p>
	{/if}

	<dl>
		{#each services as service (service.id)}
			<div>
				<dt>{service.label}</dt>
				<dd>{data.update ? statusLabels[data.update[service.id]] : 'Unknown'}</dd>
			</div>
		{/each}
	</dl>

	{#if data.proof}
		<ProofBlocks report={data.proof} />
	{/if}
</div>

<style>
	.status {
		padding-bottom: var(--space-24);
	}
	dl {
		margin-top: var(--space-5);
		border-top: 1px solid var(--color-line);
	}
	dl div {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-5);
		justify-content: space-between;
		padding-block: var(--space-4);
		border-bottom: 1px solid var(--color-line);
	}
	dt {
		font-weight: 600;
	}
	dd {
		margin: 0;
	}
</style>
