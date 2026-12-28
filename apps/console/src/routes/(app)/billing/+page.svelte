<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { resolve } from '$app/paths';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import CheckoutForm from '#lib/components/CheckoutForm.svelte';
	import CheckoutReturn from '#lib/components/CheckoutReturn.svelte';
	import { CreditCard } from '#lib/icons.js';
	import Notice from '#lib/components/Notice.svelte';
	import ProblemNotice from '#lib/components/ProblemNotice.svelte';
	import { bytes } from '#lib/format.js';

	let { data, form } = $props();
	const l = $derived(data.limits);
	const live = $derived(data.live);
	const paymentOverdue = $derived(live?.status === 'past_due' || live?.status === 'unpaid');
	const portalLabel = $derived(
		paymentOverdue
			? 'Open Stripe payment portal'
			: live?.card_missing
				? 'Add a card in Stripe'
				: 'Manage payment details'
	);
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
{#if data.checkoutReturn}
	<CheckoutReturn status={data.checkoutReturn} route="/(app)/billing" />
{/if}
{#if live && data.usageLabels}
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
	{#if data.checkout === 'cancelled'}
		<Notice tone="info" title="Checkout cancelled" live />
	{/if}
	<div class="two">
		<section class="card pad" aria-labelledby="live-plan-h">
			<h2 id="live-plan-h">Plan</h2>
			<p class="big">{live.plan ?? 'No paid plan'}</p>
			<p>
				{paymentOverdue
					? 'Payment overdue'
					: live.card_missing
						? 'Card missing'
						: live.status.replaceAll('_', ' ')}
			</p>
			{#if live.card_missing}
				<p>Paid storage is paused because your subscription has no card.</p>
			{:else if live.plan && live.capacity_status === 'awaiting_payment'}
				<p>Storage access starts after your payment is confirmed.</p>
			{:else if live.plan && live.capacity_status === 'paused'}
				<p>{paymentOverdue ? 'Uploads are paused.' : 'Paid storage capacity is paused.'}</p>
			{/if}
			{#if live.checkout && live.options.length && data.checkoutReturn !== 'pending'}
				<CheckoutForm
					{live}
					extraDownloadPrice={data.extraDownloadPrice}
					preferredPlan={data.preferredPlan}
					initialRegion={data.region}
					labelledBy="live-plan-h"
				/>
			{:else if live.checkout_unavailable && !live.plan}
				<p class="muted">Checkout opens when workspace usage and storage limits are available.</p>
			{/if}
			{#if data.endsOn}
				<p>
					Your subscription ends on {data.endsOn}.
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
			{#if paymentOverdue}
				<p id="payment-help">
					{#if live.portal}
						Open Stripe to review your overdue invoices and update your payment method. Return here
						to check your payment status.
					{:else}
						The payment portal is unavailable for this workspace.
						<a href="https://kofra.app/support">Contact Kofra support</a> for help with your overdue payment.
					{/if}
				</p>
			{:else if live.card_missing}
				<p id="payment-help">
					{#if live.portal}
						Add a card in Stripe, then return here to check your plan. If the card still shows as
						missing, <a href="https://kofra.app/support">contact Kofra support</a>.
					{:else}
						The payment portal is unavailable for this workspace.
						<a href="https://kofra.app/support">Contact Kofra support</a> to add a card.
					{/if}
				</p>
			{:else}
				<p class="muted">Stripe hosts payment methods and invoices.</p>
			{/if}
			{#if live.portal}
				<form method="POST" action="?/portal" aria-labelledby="live-pay-h">
					<Csrf />
					<button
						class="btn-plain"
						type="submit"
						aria-describedby={paymentOverdue || live.card_missing ? 'payment-help' : undefined}
					>
						{portalLabel}
					</button>
				</form>
			{/if}
		</section>
	</div>
	<section class="card pad" aria-labelledby="billing-usage-h">
		<h2 id="billing-usage-h">Usage</h2>
		<dl class="kv">
			<dt>Currently stored</dt>
			<dd>{data.usageLabels.storage}</dd>
			<dt>Average storage this month</dt>
			<dd>{data.usageLabels.storageMonth}</dd>
			<dt>Approximate requests this month</dt>
			<dd>{data.usageLabels.requests}</dd>
		</dl>
	</section>
{:else if l && data.billing}
	{#if data.checkout === 'done' && data.billing.enabled}
		<Notice tone="info" title="Returned from test checkout" live />
	{:else if data.checkout === 'cancelled' && data.billing.enabled}
		<Notice tone="info" title="Checkout cancelled" live />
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
			<p class="big"><Icon icon={CreditCard} class="icon" />No payment method</p>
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
