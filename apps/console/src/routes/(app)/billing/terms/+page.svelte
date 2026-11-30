<script lang="ts">
	import { resolve } from '$app/paths';
	let { data } = $props();
	const terms = $derived(data.terms);
</script>

<svelte:head>
	<title>Refund and cancellation terms: Kofra console</title>
</svelte:head>

<div class="ph"><h1>Refund and cancellation terms</h1></div>

<section class="card pad" aria-label="Seller information">
	<p><strong>{terms.seller_legal_name}</strong></p>
	<address>{terms.seller_address}</address>
	<p><a href={`mailto:${terms.support_email}`}>{terms.support_email}</a></p>
	<p>
		<a href="https://kofra.app/legal/terms">Terms</a> ·
		<a href="https://kofra.app/legal/privacy">Privacy</a> ·
		<a href={`mailto:${terms.support_email}?subject=Data%20processing%20agreement`}>
			Request a DPA
		</a>
	</p>
</section>

<ol class="card pad terms">
	{#each terms.clauses as clause (clause.title)}
		<li><strong>{clause.title}</strong> {clause.text}</li>
	{/each}
</ol>

<section class="card pad" aria-labelledby="withdrawal-form">
	<h2 id="withdrawal-form">Model withdrawal form</h2>
	<p>Complete and send this form if you wish to withdraw from your contract.</p>
	<p>
		To {terms.seller_legal_name} at
		<a href={`mailto:${terms.support_email}`}>{terms.support_email}</a>.
	</p>
	<p>I hereby give notice that I withdraw from my contract for the provision of this service.</p>
	<ul>
		<li>Service ordered and order date</li>
		<li>Name and address of consumer</li>
		<li>Date and signature if sent on paper</li>
	</ul>
	<p><a href={resolve('/(app)/billing')}>Go to Billing to withdraw online</a>.</p>
</section>

<style>
	address {
		white-space: pre-line;
	}
	.terms {
		padding-inline-start: var(--space-8);
	}
	.terms li + li {
		margin-block-start: var(--space-3);
	}
</style>
