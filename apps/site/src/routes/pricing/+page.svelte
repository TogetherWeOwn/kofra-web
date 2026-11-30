<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { FAQ, Link } from '@kofra/ui';
	import PageHead from '#lib/components/PageHead.svelte';
	import { FAQ_PRICING, FOUNDING_BLOCKS, PRIMARY_CTA } from '#lib/content.js';
	import { CALCULATOR } from '#lib/pages/calculator.js';
	import { PRICING } from '#lib/pages/pricing.js';
</script>

<PageHead heading={PRICING.heading} lead={PRICING.lead} />

<section class="sec sec-tight" aria-labelledby="blocks-h">
	<div class="wrap">
		<h2 id="blocks-h" class="h2-sm">{FOUNDING_BLOCKS.heading}</h2>
		<p>{FOUNDING_BLOCKS.lead} {FOUNDING_BLOCKS.availability}</p>
	</div>
</section>

<section class="sec sec-tight" aria-labelledby="how-h">
	<div class="wrap">
		<h2 class="h2-sm" id="how-h">{PRICING.how.heading}</h2>
		<ul class="checks" aria-labelledby="how-h">
			{#each PRICING.how.lines as line (line)}
				<li><Check size={17} strokeWidth={1.75} />{line}</li>
			{/each}
		</ul>
		<p><Link href="/calculator">{CALCULATOR.label}</Link></p>
		<p><Link href={PRIMARY_CTA.href}>{PRIMARY_CTA.label}</Link></p>
	</div>
</section>

<section class="sec sec-alt" aria-labelledby="pfaq-h">
	<div class="wrap faq-grid">
		<div><h2 id="pfaq-h">{PRICING.faqHeading}</h2></div>
		<FAQ items={FAQ_PRICING} />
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
