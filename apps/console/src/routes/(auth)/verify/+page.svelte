<script lang="ts">
	import { Button } from '@kofra/ui';
	import { resolve } from '$app/paths';
	import Notice from '#lib/components/Notice.svelte';
	import ActionForm from '#lib/components/account/ActionForm.svelte';
	import Field from '#lib/components/account/Field.svelte';

	let { data, form } = $props();
	const email = $derived(form?.email ?? data.email);
	const invalid = $derived(form?.problem?.code === 'token_invalid');
	const confirming = $derived(data.token && !invalid && !form?.sent && !form?.resend);
	const signIn = $derived(
		resolve(data.signInToStart ? '/(auth)/sign-in?next=%2Fstart' : '/(auth)/sign-in')
	);
	const heading = $derived(
		confirming || data.changed || form?.changed
			? 'Confirm your email address'
			: data.invited
				? 'Continue to Kofra'
				: invalid || form?.resend
					? 'Get a new confirmation link'
					: 'Check your inbox'
	);
</script>

<svelte:head>
	<title>{heading}: Kofra console</title>
</svelte:head>
<h1>{heading}</h1>
{#if data.changed || form?.changed}
	<Notice tone="success" live><p>Your new email address is confirmed.</p></Notice>
	<p><a href={resolve('/(auth)/sign-in')}>Sign in</a></p>
{:else if confirming}
	<ActionForm
		action={'?/confirm&' + new URLSearchParams({ token: data.token })}
		csrf={data.csrf}
		result={form}
	>
		<input type="hidden" name="token" value={data.token} />
		<Field
			name="password"
			label="Password"
			type="password"
			autocomplete="current-password"
			hint="Enter the password you chose for this account. Not needed for a change of address."
			required={false}
			result={form}
		/>
		<div class="actions"><Button type="submit">Confirm email address</Button></div>
	</ActionForm>
{:else}
	{#if data.invited}
		<p>
			<a href={signIn}>Sign in</a>
			to continue. If you received a confirmation email, open its link first.
		</p>
	{:else if email && !invalid && !form?.sent && !form?.resend}
		<p>Open the link we sent to {email}. If it hasn’t arrived, check your spam folder.</p>
	{/if}
	{#if form?.sent}
		<Notice tone="success" live>
			<p>If this address still needs confirmation, a new link will arrive shortly.</p>
		</Notice>
	{/if}
	<ActionForm
		action={'?/resend&' + new URLSearchParams({ email, ...(data.invited ? { invited: '1' } : {}) })}
		csrf={data.csrf}
		result={form}
	>
		{#if data.email && !invalid && form?.field !== 'email'}
			<input type="hidden" name="email" value={email} />
		{:else}
			<Field
				name="email"
				label="Email"
				hint="Use the address you entered when you created your account."
				type="email"
				autocomplete="email"
				defaultValue={email}
				result={form}
			/>
		{/if}
		<div class="actions">
			<Button type="submit">Request a confirmation link</Button>
		</div>
	</ActionForm>
	{#if data.signedIn}
		<p><a href={resolve('/(auth)/sign-out')}>Sign out</a> to use another address.</p>
	{:else if !data.invited}
		<p>Already confirmed your email? <a href={signIn}>Sign in to continue</a>.</p>
	{/if}
{/if}
