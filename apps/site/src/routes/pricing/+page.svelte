<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { FAQ, Link, PricingTable } from '@kofra/ui';
	import Blocks from '#lib/components/Blocks.svelte';
	import PageHead from '#lib/components/PageHead.svelte';
	import { FAQ_PRICING, FOUNDING_BLOCKS, PRIMARY_CTA, SWITCH_TO_KOFRA } from '#lib/content.js';
	import { BENCHMARKS } from '#lib/pages/benchmarks.js';
	import {
		PAYG_START,
		PAYG_START_BLOCKS,
		PLAN_COMPARISON,
		PLAN_COMPARISON_BLOCKS,
		PRICING,
		livePricingFaq,
		planCards
	} from '#lib/pages/pricing.js';

	let { data } = $props();

	// Live prices come from the API's catalogue; without them the page keeps its announcement.
	const cards = $derived(
		data.prices
			? planCards(data.prices, (plan) =>
					data.signupLinks
						? {
								label: `Choose ${plan.label}`,
								href: `${data.signupOrigin}/signup?${new URLSearchParams({ plan: plan.id })}`
							}
						: PRIMARY_CTA
				)
			: null
	);
</script>

<PageHead heading={PRICING.heading} lead={PRICING.lead} />

<section class="sec sec-tight" aria-labelledby={PLAN_COMPARISON.id}>
	<div class="wrap">
		<h2 id={PLAN_COMPARISON.id} class="h2-sm">{PLAN_COMPARISON.heading}</h2>
		<Blocks blocks={PLAN_COMPARISON_BLOCKS} />
	</div>
</section>

{#if cards}
	<section class="sec sec-tight" aria-labelledby="plans-h">
		<div class="wrap">
			<h2 id="plans-h" class="h2-sm">{PRICING.plansHeading}</h2>
			<PricingTable plans={cards} headingLevel={3} />
			<p class="muted">{PRICING.taxNote}</p>
		</div>
	</section>
{/if}

<section class="sec sec-tight" aria-labelledby="how-h">
	<div class="wrap">
		<h2 class="h2-sm" id="how-h">{PRICING.how.heading}</h2>
		{#if !cards}<p>{PRICING.how.plannedRate}</p>{/if}
		<ul class="checks" aria-labelledby="how-h">
			{#each PRICING.how.lines as line (line)}
				<li><Check size={17} strokeWidth={1.75} aria-hidden="true" />{line}</li>
			{/each}
		</ul>
		<p><Link href={SWITCH_TO_KOFRA.href}>{SWITCH_TO_KOFRA.label}</Link></p>
		<p><Link href={BENCHMARKS.path}>{BENCHMARKS.label}</Link></p>
	</div>
</section>

<section class="sec sec-tight" aria-labelledby={PAYG_START.id}>
	<div class="wrap">
		<h2 id={PAYG_START.id} class="h2-sm">{PAYG_START.heading}</h2>
		<Blocks blocks={PAYG_START_BLOCKS} />
	</div>
</section>

<section class="sec sec-tight" aria-labelledby="prepaid-h">
	<div class="wrap">
		<h2 id="prepaid-h" class="h2-sm">{PRICING.prepaid.heading}</h2>
		<p>{PRICING.prepaid.terms} {PRICING.prepaid.discount}</p>
		<p>{PRICING.prepaid.availability}</p>
	</div>
</section>

<section class="sec sec-tight" aria-labelledby="blocks-h">
	<div class="wrap">
		<h2 id="blocks-h" class="h2-sm">{FOUNDING_BLOCKS.heading}</h2>
		<p>{FOUNDING_BLOCKS.lead}</p>
		{#if !data.prices?.plans.some((plan) => plan.founders_spots_left !== null)}
			<p>{FOUNDING_BLOCKS.availability}</p>
		{/if}
	</div>
</section>

<section class="sec sec-alt" aria-labelledby="pfaq-h">
	<div class="wrap faq-grid">
		<div><h2 id="pfaq-h">{PRICING.faqHeading}</h2></div>
		<FAQ items={data.prices ? livePricingFaq(data.prices) : FAQ_PRICING} />
	</div>
</section>

<style>
	.checks {
		display: grid;
		gap: 10px;
		padding: 0;
		list-style: none;
	}
	.checks li {
		display: flex;
		gap: 10px;
		align-items: flex-start;
	}
	.checks :global(svg) {
		flex: none;
		margin-top: 3px;
		color: var(--color-success);
	}
</style>
