<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '@kofra/ui';
	import ProblemNotice from '#lib/components/ProblemNotice.svelte';
	import TokenReveal from '#lib/components/TokenReveal.svelte';
	import ActionForm from '#lib/components/account/ActionForm.svelte';

	let { data, form } = $props();
</script>

<svelte:head><title>Roll token: Kofra console</title></svelte:head>

{#if form?.created}
	<h1>Replacement API token</h1>
	<TokenReveal token={form.created} sample={data.mode !== 'live'} rolled />
{:else if data.token}
	<h1>Roll {data.token.name}?</h1>
	<div class="card pad">
		<p>
			The current token stops working immediately. The replacement keeps its permissions,
			restrictions, and expiry.
		</p>
		<ActionForm csrf={data.csrf} result={form} invalidateAll={false}>
			<div class="actions">
				<Button type="submit">Roll token</Button>
				<a href={resolve('/(app)/tokens')}>Cancel</a>
			</div>
		</ActionForm>
	</div>
{:else}
	<h1>Token unavailable</h1>
	{#if form?.problem}
		<ProblemNotice problem={form.problem} />
	{:else}
		<p>This token is no longer available to roll.</p>
	{/if}
	<p><a href={resolve('/(app)/tokens')}>Back to API tokens</a></p>
{/if}
