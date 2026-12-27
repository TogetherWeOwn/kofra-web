<script lang="ts">
	import { afterNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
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

	/** What changed here after `data` was read. The page shows it until `data` is read again. */
	type News = {
		passkeys: Passkey[];
		codesLeft: number | null;
		totp: boolean;
		/** Nothing was read, because new codes were on screen. Read once they are gone. */
		readLater: boolean;
	};
	let learned = $state.raw<(News & { after: typeof data }) | null>(null);
	const news = $derived(learned?.after === data ? learned : null);
	function learn(more: Partial<News>) {
		const known = news ?? { passkeys: [], codesLeft: null, totp: false, readLater: false };
		learned = { ...known, ...more, after: data };
	}

	const passkeys = $derived.by(() => {
		if (!news) return data.passkeys;
		const ids = new Set(data.passkeys.map((key) => key.id));
		return [...data.passkeys, ...news.passkeys.filter((key) => !ids.has(key.id))];
	});
	const totpCodes = $derived(
		form?.section === 'totpConfirm' && !form.problem && form.codes ? form.codes : null
	);
	const recoveryCodes = $derived(
		form?.section === 'recovery' && !form.problem && form.codes ? form.codes : null
	);
	const newCodes = $derived(recoveryCodes ?? totpCodes);
	$effect(() => {
		if (!newCodes) return;
		const more = { codesLeft: newCodes.length, readLater: true, ...(totpCodes && { totp: true }) };
		untrack(() => learn(more));
	});
	afterNavigate(() => {
		if (newCodes || !news?.readLater) return;
		learn({ readLater: false });
		void invalidateAll();
	});
	const totpEnabled = $derived(user.totp || Boolean(totpCodes) || Boolean(news?.totp));
	const hasPasskeys = $derived(passkeys.length > 0 || user.passkeys > 0);
	const recoveryCodesLeft = $derived(
		newCodes?.length ?? news?.codesLeft ?? user.recovery_codes_left
	);

	function recordPasskey(passkey: Passkey, codes: string[] | null) {
		learn({
			passkeys: [...(news?.passkeys ?? []), passkey],
			...(codes && { codesLeft: codes.length })
		});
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
