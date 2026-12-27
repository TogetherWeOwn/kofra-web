<script lang="ts">
	import { afterNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import type { Passkey } from '#lib/server/account/types.js';
	import Profile from '#lib/components/account/Profile.svelte';
	import Email from '#lib/components/account/Email.svelte';
	import Passkeys from '#lib/components/account/Passkeys.svelte';
	import Password from '#lib/components/account/Password.svelte';
	import TwoStep from '#lib/components/account/TwoStep.svelte';
	import Recovery from '#lib/components/account/Recovery.svelte';
	import Devices from '#lib/components/account/Devices.svelte';
	import SecurityLog from '#lib/components/account/SecurityLog.svelte';

	let { data, form } = $props();
	const user = $derived(data.user);
	let added = $state.raw<{
		forData: typeof data;
		passkeys: Passkey[];
		codesLeft: number | null;
	} | null>(null);
	let totpConfirmedFor = $state.raw<typeof data | null>(null);

	const pending = $derived(added?.forData === data ? added : null);
	const passkeys = $derived.by(() => {
		if (!pending) return data.passkeys;
		const ids = new Set(data.passkeys.map((key) => key.id));
		return [...data.passkeys, ...pending.passkeys.filter((key) => !ids.has(key.id))];
	});
	const totpCodes = $derived(
		form?.section === 'totpConfirm' && !form.problem && form.codes ? form.codes : null
	);
	const recoveryCodes = $derived(
		form?.section === 'recovery' && !form.problem && form.codes ? form.codes : null
	);
	const newCodes = $derived(recoveryCodes ?? totpCodes);
	$effect(() => {
		if (totpCodes) totpConfirmedFor = data;
	});
	// Nothing is read while new codes are on screen. Once they are gone, the page is read again.
	let unread = false;
	$effect(() => {
		if (newCodes) unread = true;
	});
	afterNavigate(() => {
		if (!unread || newCodes) return;
		unread = false;
		void invalidateAll();
	});
	const totpEnabled = $derived(user.totp || Boolean(totpCodes) || totpConfirmedFor === data);
	const hasPasskeys = $derived(passkeys.length > 0 || user.passkeys > 0);
	const recoveryCodesLeft = $derived(
		newCodes?.length ?? pending?.codesLeft ?? user.recovery_codes_left
	);

	function recordPasskey(passkey: Passkey, codes: string[] | null) {
		const prior = added?.forData === data ? added : null;
		added = {
			forData: data,
			passkeys: [...(prior?.passkeys ?? []), passkey],
			codesLeft: codes?.length ?? prior?.codesLeft ?? null
		};
	}
</script>

<svelte:head><title>Account: Kofra console</title></svelte:head>
<div class="ph"><h1>Account</h1></div>
<Profile name={user.name} csrf={data.csrf} result={form?.section === 'profile' ? form : null} />
<Email
	email={user.email}
	verified={user.email_verified}
	csrf={data.csrf}
	result={form?.section === 'email' ? form : null}
/>
<Password
	passwordOptional={data.passwordOptional}
	changed={page.url.searchParams.get('password') === 'changed'}
	csrf={data.csrf}
	result={form?.section === 'password' ? form : null}
/>
<TwoStep
	enabled={totpEnabled}
	{hasPasskeys}
	disable={data.disable}
	csrf={data.csrf}
	result={form?.section.startsWith('totp') ? form : null}
/>
<Passkeys
	{passkeys}
	defaultName={data.defaultPasskeyName}
	removeId={data.removePasskey}
	needsPassword={!totpEnabled && !hasPasskeys}
	{recoveryCodesLeft}
	preserveCodes={Boolean(newCodes)}
	codesReplaced={Boolean(newCodes)}
	csrf={data.csrf}
	result={form?.section === 'renamePasskey' || form?.section === 'removePasskey' ? form : null}
	onregistered={recordPasskey}
/>
<Recovery
	enabled={totpEnabled || hasPasskeys}
	count={recoveryCodesLeft}
	csrf={data.csrf}
	result={form?.section === 'recovery' ? form : null}
/>
<Devices
	sessions={data.sessions}
	csrf={data.csrf}
	result={form?.section.startsWith('revoke') ? form : null}
/>
<SecurityLog events={data.security} />
