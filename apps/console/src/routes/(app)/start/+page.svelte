<script lang="ts">
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import { resolve } from '$app/paths';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import CheckoutForm from '#lib/components/CheckoutForm.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import FirstUpload from '#lib/components/FirstUpload.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import ProblemNotice from '#lib/components/ProblemNotice.svelte';

	let { data, form } = $props();
	const created = $derived(form && 'created' in form ? form.created : null);
	const replay = $derived(form && 'replay' in form ? form.replay : null);
	const invalid = $derived(form && 'invalid' in form ? form.invalid : null);
	// Stages that wait on something outside the page reload themselves.
	const refresh = $derived(
		created
			? null
			: data.stage === 'setting_up' || data.stage === 'confirming'
				? 3
				: data.stage === 'waiting'
					? 10
					: null
	);
</script>

<svelte:head>
	<title>Get started: Kofra console</title>
	{#if refresh}<meta http-equiv="refresh" content={String(refresh)} />{/if}
</svelte:head>

<div class="ph">
	<div>
		<h1>Get started</h1>
		<p>Choose a plan, pay with Stripe, then upload your first file.</p>
	</div>
</div>

{#if form?.problem}<ProblemNotice problem={form.problem} />{/if}

{#if created}
	<FirstUpload {created} webdav={data.stage === 'paid' ? data.webdav : null} />
{:else if replay}
	<section class="card pad" aria-labelledby="replay-h">
		<h2 id="replay-h">Your key for {replay.bucket}</h2>
		<p>
			A key for this bucket was already created. If you saved its secret, use it. If not, replace
			it.
		</p>
		<CopyField id="replay-key-id" label="Access key ID" value={replay.id} />
		<form method="POST" action="?/replace" aria-labelledby="replay-h">
			<Csrf />
			<input type="hidden" name="key_id" value={replay.id} />
			<input type="hidden" name="bucket" value={replay.bucket} />
			<button class="btn-plain" type="submit">Replace this key</button>
		</form>
	</section>
{:else if data.stage === 'setting_up'}
	<Notice tone="info" title="Setting up your workspace" live>
		<p>This takes a few seconds. The page continues on its own.</p>
	</Notice>
{:else if data.stage === 'confirming'}
	<Notice tone="info" title="Confirming your payment" live>
		<p>Stripe is confirming your subscription. The page continues on its own.</p>
	</Notice>
{:else if data.stage === 'waiting'}
	<Notice tone="info" title="Checkout opens in a moment">
		<p>Your workspace is getting its storage ready. The page continues on its own.</p>
	</Notice>
{:else if data.stage === 'billing'}
	<Notice tone="info" title="Your plan is not active">
		<p><a href={resolve('/(app)/billing')}>Open Billing</a> to see its status.</p>
	</Notice>
{:else if data.stage === 'choose'}
	{#if data.checkout === 'cancelled'}
		<Notice tone="info" title="Checkout cancelled" live><p>Nothing was charged.</p></Notice>
	{/if}
	<section class="card pad" aria-labelledby="plan-h">
		<h2 id="plan-h">1. Choose your plan</h2>
		<CheckoutForm
			live={data.live}
			extraDownloadPrice={data.extraDownloadPrice}
			preferredPlan={data.preferredPlan}
			initialRegion={data.region}
			labelledBy="plan-h"
			submitLabel="Continue to secure payment"
		/>
	</section>
{:else if data.stage === 'paid'}
	{#if data.firstStored}
		<Notice tone="success" title="Your first file is stored">
			<p><a href={resolve('/(app)/buckets')}>Open your buckets</a></p>
		</Notice>
	{:else}
		{#if data.checkout === 'done'}
			<Notice tone="success" title="Payment received" live>
				<p>Your plan is active. Next, create a bucket and an access key for it.</p>
			</Notice>
		{/if}
		<section class="card pad" aria-labelledby="bucket-h">
			<h2 id="bucket-h">2. Create your first bucket and key</h2>
			<form method="POST" action="?/provision" aria-labelledby="bucket-h">
				<Csrf />
				<div class="field">
					<label for="bucket">Bucket name</label>
					<input
						class="input"
						id="bucket"
						name="bucket"
						required
						minlength="3"
						maxlength="63"
						autocomplete="off"
						spellcheck="false"
						value={form && 'bucket' in form ? form.bucket : data.bucket}
						aria-describedby="bucket-help{invalid === 'bucket' ? ' bucket-err' : ''}"
						aria-invalid={invalid === 'bucket' ? 'true' : undefined}
					/>
					<p class="help" id="bucket-help">
						Lowercase letters, digits and hyphens. The key can read and write this bucket only.
					</p>
					{#if invalid === 'bucket'}<p class="err" id="bucket-err">
							<CircleAlert class="icon" aria-hidden="true" />Use 3 to 63 lowercase letters, digits
							or hyphens, starting and ending with a letter or digit.
						</p>{/if}
				</div>
				<button class="btn-plain" type="submit">Create bucket and key</button>
			</form>
		</section>
	{/if}
{/if}
