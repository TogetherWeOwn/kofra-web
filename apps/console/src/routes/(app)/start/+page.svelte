<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { CircleAlert } from '#lib/icons.js';
	import { enhance } from '$app/forms';
	import { beforeNavigate, refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import CheckoutForm from '#lib/components/CheckoutForm.svelte';
	import CheckoutReturn from '#lib/components/CheckoutReturn.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import FirstUpload from '#lib/components/FirstUpload.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import ProblemNotice from '#lib/components/ProblemNotice.svelte';
	import { enhanceOnce, showSecret } from '#lib/forms.js';

	let { data, form } = $props();
	let editedBucket = $state<string>();
	let provisionVersion = 0;
	beforeNavigate(() => {
		provisionVersion++;
	});

	const provision = enhanceOnce(({ formElement }) => {
		const version = ++provisionVersion;
		const submittedEdit = editedBucket;
		return async ({ result, update }) => {
			if (provisionVersion !== version || !formElement.isConnected) return;
			if (result.type === 'success') {
				await showSecret(async (options) => {
					if (provisionVersion === version) await update(options);
				});
				return;
			}
			if (result.type === 'failure') {
				// Render the failure with the current billing state, as a native POST does.
				await refreshAll();
				if (provisionVersion !== version) return;
				if (editedBucket === submittedEdit) editedBucket = undefined;
			}
			await update({ reset: false, navigate: false });
		};
	});

	// The load after a failed POST may already see a different billing state.
	const provisionBlocked = $derived(form?.provisionBlocked === true);
	const created = $derived(form && 'created' in form ? form.created : null);
	const replay = $derived(form && 'replay' in form ? form.replay : null);
	const upload = $derived(
		created ??
			(replay && data.account && !form?.problem
				? { ...replay, endpoint: data.account.s3_endpoint }
				: null)
	);
	const invalid = $derived(form && 'invalid' in form ? form.invalid : null);
	const refresh = $derived(created || replay ? null : data.refresh);
</script>

<svelte:head>
	<title>Get started: Kofra console</title>
	{#if refresh}<meta http-equiv={refresh.equiv} content={refresh.content} />{/if}
</svelte:head>

{#snippet stalled(title: string, what: string, billing: boolean)}
	<Notice tone="warning" {title}>
		<p>{what}</p>
		<p>
			<a href={data.retry ?? resolve('/(app)/start')} data-sveltekit-reload>Check again</a>. If it
			stays like this, {#if billing}open <a href={resolve('/(app)/billing')}>Billing</a> to see your plan,
				or
			{/if}<a href="https://kofra.app/support">contact Kofra support</a>.
		</p>
	</Notice>
{/snippet}

<div class="ph">
	<div>
		<h1>Get started</h1>
		<p>Choose a plan, pay with Stripe, then upload your first file.</p>
	</div>
</div>

{#if provisionBlocked}
	{#if !data.hold}
		<ProblemNotice
			problem={{
				message:
					data.stage === 'paid' && !data.firstStored
						? 'The bucket and key were not created. Try again.'
						: 'The bucket and key were not created.'
			}}
		/>
	{/if}
{:else if form?.problem}
	<ProblemNotice problem={form.problem} />
{/if}
{#if data.checkoutReturn && !created && !replay}
	<CheckoutReturn status={data.checkoutReturn} route="/(app)/start" />
{/if}

{#if created || replay}
	{#if upload}
		<FirstUpload {upload} webdav={data.stage === 'paid' ? data.webdav : null} />
	{/if}
	{#if replay}
		<section class="card pad" aria-labelledby="replay-h">
			<h2 id="replay-h">Lost your secret access key?</h2>
			<p>Replacing the key revokes this one and gives you a new secret.</p>
			{#if !upload}
				<CopyField id="replay-key-id" label="Access key ID" value={replay.id} />
			{/if}
			<form method="POST" action="?/replace" aria-labelledby="replay-h">
				<Csrf />
				<input type="hidden" name="key_id" value={replay.id} />
				<input type="hidden" name="bucket" value={replay.bucket} />
				<button class="btn-plain" type="submit">Replace this key</button>
			</form>
		</section>
	{/if}
{:else if data.stage === 'setting_up' && data.stalled}
	{@render stalled(
		'Setting up your workspace is taking longer than expected',
		'Your workspace is not ready yet, so there is nothing to pay for or upload to. This page stopped reloading itself.',
		false
	)}
{:else if data.stage === 'waiting' && data.stalled}
	{@render stalled(
		'Checkout is taking longer than expected',
		'Your workspace’s storage and billing are not ready yet, so plans are not offered. This page stopped reloading itself.',
		true
	)}
{:else if data.stage === 'setting_up'}
	<Notice tone="info" title="Setting up your workspace" live>
		<p>This takes a few seconds. The page continues on its own.</p>
	</Notice>
{:else if data.stage === 'waiting'}
	<Notice tone="info" title="Checkout opens in a moment">
		<p>Your workspace is getting its storage ready. The page continues on its own.</p>
	</Notice>
{:else if data.stage === 'billing'}
	{#if data.hold}
		<Notice
			tone={provisionBlocked ? 'danger' : 'info'}
			title={data.hold.title}
			live={provisionBlocked}
		>
			<p>{data.hold.message}</p>
			{#if data.hold.portal}
				<form method="POST" action="{resolve('/(app)/billing')}?/portal" class="portal-form">
					<Csrf />
					<button class="btn-plain" type="submit">{data.hold.action}</button>
				</form>
			{:else}
				<p><a href={resolve('/(app)/billing')}>{data.hold.action}</a></p>
			{/if}
		</Notice>
	{/if}
{:else if data.stage === 'choose'}
	{#if data.checkout === 'cancelled'}
		<Notice tone="info" title="Checkout cancelled" live />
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
		{@const bucket = editedBucket ?? (form && 'bucket' in form ? form.bucket : data.bucket)}
		<section class="card pad" aria-labelledby="bucket-h">
			<h2 id="bucket-h">2. Create your first bucket and key</h2>
			{#if data.resumed && bucket === data.bucket}<p>
					You started with <strong>{bucket}</strong>. Continue to see its key and upload commands.
				</p>{/if}
			<form method="POST" action="?/provision" aria-labelledby="bucket-h" use:enhance={provision}>
				<Csrf />
				<div class="field">
					<label for="bucket">Bucket name</label>
					<input
						class="input mono"
						id="bucket"
						name="bucket"
						required
						minlength="3"
						autocomplete="off"
						autocapitalize="none"
						spellcheck="false"
						bind:value={() => bucket, (value) => (editedBucket = value)}
						aria-describedby="bucket-help{invalid === 'bucket' ? ' bucket-err' : ''}"
						aria-invalid={invalid === 'bucket' ? 'true' : undefined}
					/>
					<p class="help" id="bucket-help">{data.bucketHelp}</p>
					{#if invalid === 'bucket'}<p class="err" id="bucket-err">
							<Icon icon={CircleAlert} class="icon" />Use 3 to 63 lowercase letters, digits or
							hyphens, starting and ending with a letter or digit.
						</p>{/if}
				</div>
				<button class="btn-plain" type="submit">Create bucket and key</button>
			</form>
		</section>
	{/if}
{/if}

<style>
	.portal-form {
		margin-top: var(--space-2);
	}
</style>
