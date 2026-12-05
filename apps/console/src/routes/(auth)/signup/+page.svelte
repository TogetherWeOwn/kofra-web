<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '@kofra/ui';
	import { onMount } from 'svelte';
	import ActionForm from '#lib/components/account/ActionForm.svelte';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import Field from '#lib/components/account/Field.svelte';
	import ProblemNotice from '#lib/components/ProblemNotice.svelte';

	let { data, form } = $props();
	let formReady = $state(false);
	let challengePending = $state(false);
	const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

	onMount(() => {
		formReady = true;
	});
</script>

<svelte:head>
	<title>Create your account: Kofra console</title>
	{#if data.turnstileSiteKey}<script src={TURNSTILE_SCRIPT} async defer></script>{/if}
</svelte:head>

{#snippet fields()}
	<Field name="name" label="Name" autocomplete="name" defaultValue={form?.name ?? ''} />
	<Field
		name="email"
		label="Email"
		type="email"
		autocomplete="email"
		defaultValue={form?.email ?? ''}
		result={form}
	/>
	<Field
		name="password"
		label="Password"
		type="password"
		autocomplete="new-password"
		hint="At least 12 characters."
		minlength={12}
		result={form}
	/>
	{#if data.plan}<input type="hidden" name="plan" value={data.plan} />{/if}
	{#if data.legalVersion}
		<input type="hidden" name="legal_version" value={data.legalVersion} />
		<p>
			By creating an account, you agree to the <a href="https://kofra.app/legal/terms">
				Terms of Service
			</a>, <a href="https://kofra.app/legal/privacy">Privacy Policy</a> and
			<a href="https://kofra.app/legal/dpa">Data Processing Agreement</a>
			(effective {data.legalVersion}).
		</p>
	{/if}
{/snippet}

<h1>Create your account</h1>
{#if data.invite}
	<ActionForm csrf={data.csrf} result={form}>
		{@render fields()}
		<div class="actions"><Button type="submit">Create account</Button></div>
	</ActionForm>
{:else if data.open}
	<p>
		Creating an account is free. After you confirm your email and sign in, you can choose a storage
		plan and set up billing in Stripe Checkout before your first upload.
	</p>
	<!-- A full page post: the security check gives one answer per page load. -->
	<form
		method="POST"
		class="form"
		onsubmit={(event) => {
			// An early POST would reload the form before Turnstile can supply its response.
			challengePending = !new FormData(event.currentTarget).get('cf-turnstile-response');
			if (challengePending) event.preventDefault();
		}}
	>
		<Csrf />
		{#if form?.problem && !('field' in form && form.field)}<ProblemNotice
				problem={form.problem}
			/>{/if}
		{@render fields()}
		<div>
			{#if data.turnstileSiteKey}
				<div class="cf-turnstile" data-sitekey={data.turnstileSiteKey} data-action="signup"></div>
			{/if}
			<noscript><p class="help">Enable JavaScript to complete the security check.</p></noscript>
			<div role="status">
				{#if challengePending}<p class="help">Complete the security check and try again.</p>{/if}
			</div>
		</div>
		<div class="actions">
			<!-- Before hydration, even Enter in a field must wait for the submit guard. -->
			<Button type="submit" disabled={!formReady}>Create account</Button>
		</div>
	</form>
{:else}
	<p>
		Kofra is invite-only for now. If you were invited, open the link in your invitation or ask the
		sender for a new one.
	</p>
	<p><a href="https://kofra.app/pricing" rel="external">View pricing</a></p>
{/if}
{#if !data.invite}
	<p>Already have an account? <a href={resolve('/(auth)/sign-in')}>Sign in</a></p>
{/if}
