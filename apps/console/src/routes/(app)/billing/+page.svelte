<script lang="ts">
	import LegalLinks from '#lib/components/LegalLinks.svelte';
	import { resolve } from '$app/paths';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Notice from '#lib/components/Notice.svelte';
	import ProblemNotice from '#lib/components/ProblemNotice.svelte';
	import { bytes, count, date } from '#lib/format.js';

	let { data, form } = $props();
	const l = $derived(data.limits);
	const live = $derived(data.live);
	let planChoice = $state<string | undefined>();
	const desiredPlan = $derived(planChoice ?? live?.preferred_plan);
	const option = $derived(
		live?.options.find((entry) => entry.id === desiredPlan && entry.founders_spots_left !== 0)
	);
	const selectedPlan = $derived(option?.id ?? '');
	let region = $state('');
	const inclusive = $derived(live?.pricing.tax_inclusive_regions.includes(region));
	const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
</script>

<svelte:head>
	<title>Billing: Kofra console</title>
	<meta name="description" content="Your Kofra plan, payment details and invoices." />
</svelte:head>

<div class="ph">
	<div>
		<h1>Billing</h1>
		<p>Your plan, payment details and invoices.</p>
	</div>
</div>

{#if form?.problem}<ProblemNotice problem={form.problem} />{/if}
{#if live}
	{#if form?.received}
		<Notice
			tone="info"
			title={form.received === 'cancel'
				? 'Cancellation request received'
				: 'Withdrawal request received'}
			live
		>
			<p>Refresh Billing to check the subscription status.</p>
		</Notice>
	{/if}
	{#if data.checkout === 'done' && live.status !== 'active'}
		<Notice tone="info" title="Checkout returned" live>
			<p>Stripe is confirming your subscription. Refresh this page to check its status.</p>
		</Notice>
	{:else if data.checkout === 'cancelled'}
		<Notice tone="info" title="Checkout cancelled" live><p>Nothing was charged.</p></Notice>
	{/if}
	<div class="two">
		<section class="card pad" aria-labelledby="live-plan-h">
			<h2 id="live-plan-h">Plan</h2>
			<p class="big">{live.plan ?? 'No paid plan'}</p>
			<p>{live.status.replaceAll('_', ' ')}</p>
			{#if live.plan && live.capacity_status === 'awaiting_payment'}
				<p>Storage access starts after your payment is confirmed.</p>
			{:else if live.plan && live.capacity_status === 'paused'}
				<p>Paid storage capacity is paused.</p>
			{/if}
			{#if live.checkout && live.options.length}
				<form method="POST" action="?/checkout" aria-labelledby="live-plan-h">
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
								{plan.label} — {dollars.format(plan.amount)} per {plan.capacity_tb
									? ''
									: 'TB per '}{plan.interval_count === 1
									? plan.interval
									: `${plan.interval_count} ${plan.interval}s`}
								{plan.first_term_amount === null
									? ''
									: `(${dollars.format(plan.first_term_amount)} for the first term)`}
								{plan.founders_spots_left === null
									? ''
									: plan.founders_spots_left === 0
										? '· Founders sold out'
										: `· ${count(plan.founders_spots_left)} Founders ${plan.founders_spots_left === 1 ? 'spot' : 'spots'} before Checkout holds`}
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
								{#if option.minimum_monthly === null}
									The monthly minimum is unavailable.
								{:else}
									This plan has a {dollars.format(option.minimum_monthly)} monthly minimum.
								{/if}
								This plan includes downloads up to {live.pricing.download_multiple}× average
								storage.
							{/if}
							Extra downloads cost {dollars.format(live.pricing.extra_per_gb)} per GB.
						</p>
					{/if}
					<p>
						{#if inclusive}Stripe Checkout displays prices with VAT included.{/if}
						Stripe shows the full total with tax before you pay. Cancel any time in Billing.
					</p>
					<p>
						Your first payment has a {live.pricing.refund_window_days}-day refund window.
						<a href={resolve('/(app)/billing/terms')}>Read the refund and withdrawal terms</a>.
					</p>
					<p>Read the <LegalLinks billing />.</p>
					<fieldset class="consents">
						<legend>Subscription consent</legend>
						<label>
							<input type="checkbox" name="renewal" value="yes" required />
							I agree that this subscription renews automatically at the price and interval shown, unless
							I cancel in Billing.
						</label>
						{#if inclusive}
							<label>
								<input type="checkbox" name="start_now" value="yes" />
								I request that service starts during the withdrawal period.
							</label>
						{/if}
					</fieldset>
					<button class="btn-plain" type="submit">Subscribe and pay</button>
				</form>
			{:else if live.checkout_unavailable && !live.plan}
				<p class="muted">Checkout opens when workspace usage and storage limits are available.</p>
			{/if}
			{#if live.actions.ends_at}
				<p>
					Your subscription ends on {date(new Date(live.actions.ends_at * 1000).toISOString())}.
				</p>
			{:else if live.actions.pending}<p>We received your subscription request.</p>{/if}
			{#if live.actions.cancel}
				<form method="POST" action="?/cancel" aria-label="Cancel subscription">
					<Csrf />
					<button class="btn-plain" type="submit">Cancel subscription</button>
				</form>
			{/if}
			{#if live.actions.withdraw}
				<form method="POST" action="?/withdraw" aria-label="Withdraw from contract">
					<Csrf />
					<button class="btn-plain" type="submit">Withdraw from contract</button>
				</form>
			{/if}
			<p><a href={resolve('/(app)/billing/terms')}>Refund and cancellation terms</a></p>
		</section>
		<section class="card pad" aria-labelledby="live-pay-h">
			<h2 id="live-pay-h">Payment details</h2>
			<p class="muted">Stripe hosts payment methods and invoices.</p>
			{#if live.portal}
				<form method="POST" action="?/portal" aria-labelledby="live-pay-h">
					<Csrf />
					<button class="btn-plain" type="submit">Manage payment details</button>
				</form>
			{/if}
		</section>
	</div>
	<section class="card pad" aria-labelledby="billing-usage-h">
		<h2 id="billing-usage-h">Usage</h2>
		<dl class="kv">
			<dt>Currently stored</dt>
			<dd>{live.usage.stored_bytes === null ? 'Unavailable' : bytes(live.usage.stored_bytes)}</dd>
			<dt>Average storage this month</dt>
			<dd>
				{live.usage.stored_gb_month === null
					? 'Unavailable'
					: `${count(live.usage.stored_gb_month)} GB`}
			</dd>
			<dt>Approximate requests this month</dt>
			<dd>{live.usage.requests === null ? 'Unavailable' : count(live.usage.requests)}</dd>
		</dl>
	</section>
{:else if l && data.billing}
	{#if data.checkout === 'done'}
		<Notice tone="success" title="Checkout finished" live>
			<p>This was a test-mode payment: nothing was charged, and the demo plan stays as it is.</p>
		</Notice>
	{:else if data.checkout === 'cancelled'}
		<Notice tone="info" title="Checkout cancelled" live><p>Nothing was charged.</p></Notice>
	{/if}
	{#if data.billing.enabled}
		<Notice tone="warning" title="Test mode">
			<p>Payments here use test mode: use a test card, and nothing is charged.</p>
		</Notice>
	{:else}
		<Notice tone="info" title="Billing is not connected yet">
			<p>
				{data.billing.reason} Plans and payments open with the first release; until then nothing is charged.
			</p>
		</Notice>
	{/if}

	<div class="two">
		<section class="card pad" aria-labelledby="plan-h">
			<h2 id="plan-h">Plan</h2>
			<p class="big">Storage plan</p>
			<dl class="kv">
				<dt>Storage</dt>
				<dd>{l.storage_bytes === null ? 'No limit' : bytes(l.storage_bytes)}</dd>
				<dt>Uploads per 24 hours</dt>
				<dd>{l.upload_24h_bytes === null ? 'No limit' : bytes(l.upload_24h_bytes)}</dd>
				<dt>Downloads included per month</dt>
				<dd>
					{l.download_allowance_bytes === null
						? 'No allowance applies'
						: bytes(l.download_allowance_bytes)}
				</dd>
				<dt>Access keys</dt>
				<dd>Up to {l.active_keys}</dd>
				<dt>Price</dt>
				<dd>Set at launch</dd>
			</dl>
			<form method="POST" action="?/checkout">
				<Csrf />
				<button class="btn-plain" type="submit" disabled={!data.billing.enabled}>
					Choose this plan
				</button>
			</form>
		</section>
		<section class="card pad" aria-labelledby="pay-h">
			<h2 id="pay-h">Payment details</h2>
			<p class="big"><CreditCard class="icon" aria-hidden="true" />No payment method</p>
			<p class="muted">
				Cards, invoices, tax details and cancellation are managed on a secure page run by our
				payment provider. Card numbers never reach Kofra.
			</p>
			<form method="POST" action="?/portal">
				<Csrf />
				<button class="btn-plain" type="submit" disabled={!data.billing.portal}>
					Manage payment details
				</button>
			</form>
		</section>
	</div>

	<section class="card" aria-labelledby="inv-h">
		<div class="card-bar"><h2 id="inv-h" class="h3">Invoices</h2></div>
		<p class="empty muted">No invoices yet.</p>
	</section>
{/if}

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
	.big {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--font-size-xl);
		font-weight: var(--font-weight-semibold);
	}
	.empty {
		padding: var(--space-6) var(--space-4);
	}
</style>
