<script lang="ts">
	// The plan, billing region and consent form that opens hosted Stripe Checkout. Shared by
	// Billing and the self-serve /start page; the action is "?/checkout" on both.
	import { resolve } from '$app/paths';
	import { submitOnce } from '#lib/forms.js';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import type { BillingState } from '#lib/server/billing.js';
	import type { LabelledPlan } from '#lib/server/checkout.js';

	let {
		live,
		extraDownloadPrice,
		preferredPlan = null,
		initialRegion = '',
		labelledBy,
		submitLabel = 'Subscribe and pay'
	}: {
		live: Omit<BillingState, 'options'> & { options: LabelledPlan[] };
		extraDownloadPrice: string;
		preferredPlan?: string | null;
		initialRegion?: '' | 'EU' | 'UK' | 'other';
		labelledBy: string;
		submitLabel?: string;
	} = $props();

	let planChoice = $state<string | undefined>();
	const desiredPlan = $derived(planChoice ?? preferredPlan);
	const option = $derived(
		live.options.find((entry) => entry.id === desiredPlan && entry.founders_spots_left !== 0)
	);
	const selectedPlan = $derived(option?.id ?? '');
	// The form keeps the region the person picks; the default is only where it starts.
	// svelte-ignore state_referenced_locally
	let region = $state(initialRegion);
	const inclusive = $derived(live.pricing.tax_inclusive_regions.includes(region));
</script>

<form method="POST" action="?/checkout" aria-labelledby={labelledBy} {@attach submitOnce}>
	<Csrf />
	<label for="plan">Choose a plan</label>
	<select
		id="plan"
		name="plan"
		bind:value={() => selectedPlan, (value) => (planChoice = value)}
		required
	>
		<option value="" disabled>Select a plan</option>
		{#each live.options as plan (plan.id)}
			<option value={plan.id} disabled={plan.founders_spots_left === 0}>
				{plan.displayLabel}
			</option>
		{/each}
	</select>
	<input type="hidden" name="terms_revision" value={live.terms.revision} />
	<label for="tax-region">Where are you billed?</label>
	<select id="tax-region" name="tax_region" bind:value={region} required>
		<option value="">Select a billing region</option>
		<option value="EU">European Union</option>
		<option value="UK">United Kingdom</option>
		<option value="other">Elsewhere</option>
	</select>
	{#if option}
		<p>
			{#if option.capacity_tb}
				Your block includes {option.downloads_tb} TB of downloads each month.
			{:else}
				{#if option.minimumPrice === null}
					The monthly minimum is unavailable.
				{:else}
					This plan has a {option.minimumPrice} monthly minimum.
				{/if}
				This plan includes downloads up to {live.pricing.download_multiple}× average storage.
			{/if}
			Extra downloads cost {extraDownloadPrice} per GB.
		</p>
	{/if}
	<p>
		{#if inclusive}Stripe Checkout displays prices with VAT included.{/if}
		Stripe shows the full total with tax before you pay. Cancel any time in Billing.
	</p>
	<p>
		Your first payment has a {live.pricing.refund_window_days}-day refund window.
		<a href={resolve('/(app)/billing/terms')}>Refund and withdrawal terms</a>,
		<a href="https://kofra.app/legal/terms#billing">Terms</a>,
		<a href="https://kofra.app/legal/privacy">Privacy</a>
		and <a href="https://kofra.app/legal/dpa">DPA</a>.
	</p>
	<fieldset class="consents">
		<legend>Subscription consent</legend>
		<label>
			<input type="checkbox" name="renewal" value="yes" required />
			I agree that this subscription renews automatically at the price and interval shown, unless I cancel
			in Billing.
		</label>
		{#if inclusive}
			<label>
				<input type="checkbox" name="start_now" value="yes" />
				I request that service starts during the withdrawal period.
			</label>
		{/if}
	</fieldset>
	<button class="btn-plain" type="submit">{submitLabel}</button>
</form>

<style>
	.consents {
		display: grid;
		gap: var(--space-2);
		margin-block: var(--space-3);
	}
	select {
		display: block;
		min-height: 3rem;
		max-width: 100%;
		font: inherit;
		margin-block: var(--space-2) var(--space-3);
	}
</style>
