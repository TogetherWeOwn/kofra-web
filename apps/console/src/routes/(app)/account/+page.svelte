<script lang="ts">
	import { applyAction } from '$app/forms';
	import { afterNavigate, beforeNavigate, goto, invalidateAll } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import type { Passkey, SessionRow } from '#lib/server/account/types.js';
	import Profile from '#lib/components/account/Profile.svelte';
	import Email from '#lib/components/account/Email.svelte';
	import Passkeys from '#lib/components/account/Passkeys.svelte';
	import Password from '#lib/components/account/Password.svelte';
	import TwoStep from '#lib/components/account/TwoStep.svelte';
	import Recovery from '#lib/components/account/Recovery.svelte';
	import Devices from '#lib/components/account/Devices.svelte';
	import SecurityLog from '#lib/components/account/SecurityLog.svelte';
	import { provideKeptCodes, removesFactor } from '#lib/components/account/kept-codes.js';
	import { trackRecoveryCodeChanges } from '#lib/components/account/recovery-code-changes.js';

	let { data, form } = $props();
	const user = $derived(data.user);
	const accountId = $derived(user.id);

	/** What changed here after `data` was read. The page shows it until `data` is read again. */
	type News = {
		passkeys: Passkey[];
		passkeyCount: number;
		factorsUnknown: boolean;
		sessions: SessionRow[];
		codesLeft: number;
		totp: boolean;
		csrf: string;
		/** Nothing was read, because new codes were on screen. Read once they are gone. */
		readLater: boolean;
	};
	let learned = $state.raw<(Partial<News> & { after: typeof data }) | null>(null);
	const news = $derived(learned?.after === data ? learned : null);
	function learn(more: Partial<News>) {
		learned = { ...news, ...more, after: data };
	}

	/**
	 * New recovery codes, shown once. While they are here or on their way nothing reads the page,
	 * because a read that fails puts the error page in their place.
	 */
	type Codes = { from: 'passkeys' | 'totpConfirm' | 'recovery'; list: string[] };
	const answered = $derived.by((): Codes | null => {
		if (!form || form.problem || !('codes' in form) || !form.codes) return null;
		return { from: form.section === 'recovery' ? 'recovery' : 'totpConfirm', list: form.codes };
	});
	let codes = $state.raw(untrack(() => answered));
	onMount(() => {
		if (codes) show(codes);
	});
	function show(fresh: Codes) {
		codes = fresh;
		const totp = fresh.from === 'totpConfirm' && { totp: true };
		learn({ codesLeft: fresh.list.length, factorsUnknown: false, readLater: true, ...totp });
	}
	/** Answers on their way that can bring codes. */
	let waiting = $state(0);
	const held = $derived(codes !== null || waiting > 0);
	let recoveryChanges: ReturnType<typeof trackRecoveryCodeChanges> | undefined;
	$effect(() => {
		const changes = trackRecoveryCodeChanges(window, accountId, (change) => {
			codes = null;
			learn({ ...(change === 'factors' && { factorsUnknown: true }), readLater: true });
		});
		recoveryChanges = changes;
		return changes.close;
	});
	const codesOf = (from: Codes['from']) => (codes?.from === from ? codes.list : null);

	const passkeys = $derived(news?.passkeys ?? data.passkeys);
	const sessions = $derived(news?.sessions ?? data.sessions);
	const csrf = $derived(news?.csrf ?? data.accountCsrf);
	const totpEnabled = $derived(news?.totp ?? (user.totp || codes?.from === 'totpConfirm'));
	const hasPasskeys = $derived(
		news?.passkeyCount !== undefined
			? news.passkeyCount > 0
			: passkeys.length > 0 || (!news?.passkeys && user.passkeys > 0)
	);
	const recoveryCodesLeft = $derived(
		news?.factorsUnknown
			? null
			: (codes?.list.length ?? news?.codesLeft ?? user.recovery_codes_left)
	);
	/** The question a link opened. A shallow navigation changes the address and not `data`. */
	const asked = $derived(page.shallow?.url.searchParams);
	const search = $derived(asked ?? page.url.searchParams);
	const disable = $derived(asked ? asked.get('disable') === '1' : data.disable);
	const removeId = $derived(asked ? asked.get('removePasskey') : data.removePasskey);
	let passwordTried = $state(false);
	$effect.pre(() => {
		if (form?.section === 'password') passwordTried = true;
	});

	function stopRead() {
		if (navigating.to) learn({ readLater: true });
		void goto(location.href, { shallow: true, replace: true, state: page.state });
	}

	provideKeptCodes({
		get shown() {
			return codes !== null;
		},
		get held() {
			return held;
		},
		start(replacing = false) {
			return recoveryChanges?.start(replacing) ?? (() => true);
		},
		startRemoval() {
			return recoveryChanges?.startRemoval() ?? (() => false);
		},
		reveal(from, list) {
			show({ from, list });
		},
		hold() {
			waiting += 1;
			stopRead();
			return () => (waiting -= 1);
		},
		readLater() {
			learn({ readLater: true });
		},
		unsure(action) {
			// The codes on screen may have been replaced or voided already, so they are not safe to save.
			// Which second factors are left is only certain after a read.
			if (removesFactor(action)) {
				recoveryChanges?.publish('factors');
				codes = null;
				learn({ factorsUnknown: true, readLater: true });
			} else if (action === 'recovery' || action === 'totpConfirm') {
				recoveryChanges?.publish('codes');
				codes = null;
			}
		},
		changed(action, sent, answer, overlapped = false) {
			const id = sent.get('id');
			if (removesFactor(action)) {
				const { totp, passkeyCount } = answer ?? {};
				const factorsKnown = typeof totp === 'boolean' && typeof passkeyCount === 'number';
				const lastFactor = factorsKnown && !totp && passkeyCount === 0;
				if (lastFactor || !factorsKnown || overlapped) recoveryChanges?.publish('factors');
				if (!held) return;
				const removed =
					action === 'removePasskey'
						? { passkeys: passkeys.filter((key) => key.id !== id) }
						: { totp: false };
				if (lastFactor) {
					codes = null;
					learn({
						passkeys: [],
						passkeyCount,
						totp,
						codesLeft: 0,
						factorsUnknown: false,
						readLater: false
					});
				} else if (!factorsKnown || overlapped) {
					codes = null;
					learn({ ...removed, passkeyCount: undefined, factorsUnknown: true, readLater: false });
				} else if (!news?.factorsUnknown && (news?.totp !== false || news.passkeyCount !== 0)) {
					// A positive snapshot can predate a removal that already cleared the codes.
					learn({ ...removed, totp, passkeyCount, readLater: true });
				}
				return;
			}
			learn({ readLater: true });
			if (action === 'renamePasskey') {
				const name = String(sent.get('name')).trim();
				learn({ passkeys: passkeys.map((key) => (key.id === id ? { ...key, name } : key)) });
			} else if (action === 'totpConfirm') learn({ totp: true });
			else if (action === 'revoke') learn({ sessions: sessions.filter((row) => row.id !== id) });
			else if (action === 'revokeOthers')
				learn({ sessions: sessions.filter((row) => row.current) });
			else if (action === 'password' && answer?.csrf) {
				const row = { ...sessions.find((session) => session.current)!, id: String(answer.session) };
				learn({ csrf: String(answer.csrf), sessions: [row] });
			}
		}
	});

	beforeNavigate((navigation) => {
		const { from, to, type } = navigation;
		if (!held || navigation.shallow || !to || to.route.id !== from?.route.id) return;
		// The sidebar link starts this page over. It always kept the codes of a first passkey.
		const link = type === 'link' && navigation.event.target;
		const again = link instanceof Element && link.closest('a')?.ariaCurrent === 'page';
		if (again && !waiting && codes?.from !== 'passkeys') return;
		navigation.cancel();
		if (type !== 'popstate') void stay(to.url);
	});
	/** Goes to an address of this page as usual, only without the read. */
	async function stay(url: URL) {
		learn({ readLater: true });
		await applyAction({ type: 'success', status: 200, location: url.href });
		await goto(url, { shallow: true, reset: true, replace: url.href === location.href });
	}
	afterNavigate(({ type, shallow }) => {
		if (type !== 'enter' && !shallow) {
			codes = null;
			passwordTried = false;
		}
	});
	$effect(() => {
		if (held || !news?.readLater) return;
		untrack(() => learn({ readLater: false }));
		void invalidateAll();
	});

	async function recordPasskey(passkey: Passkey, list: string[] | null) {
		learn({ passkeys: [...passkeys, passkey], passkeyCount: undefined, readLater: true });
		if (list) show({ from: 'passkeys', list });
	}
</script>

<svelte:head><title>Account: Kofra console</title></svelte:head>
<div class="ph"><h1>Account</h1></div>
<Profile name={user.name} {csrf} result={form?.section === 'profile' ? form : null} />
<Email
	email={user.email}
	verified={user.email_verified}
	{csrf}
	result={form?.section === 'email' ? form : null}
/>
<Password
	passwordOptional={data.passwordOptional}
	changed={form?.section === 'password'
		? false
		: !passwordTried && search.get('password') === 'changed'}
	{csrf}
	result={form?.section === 'password' ? form : null}
/>
<TwoStep
	enabled={totpEnabled}
	{hasPasskeys}
	{disable}
	codes={codesOf('totpConfirm')}
	{csrf}
	result={form?.section.startsWith('totp') ? form : null}
/>
<Passkeys
	{passkeys}
	defaultName={data.defaultPasskeyName}
	{removeId}
	needsPassword={!totpEnabled && !hasPasskeys}
	codes={codesOf('passkeys')}
	{csrf}
	result={form?.section === 'renamePasskey' || form?.section === 'removePasskey' ? form : null}
	onregistered={recordPasskey}
/>
<Recovery
	enabled={!news?.factorsUnknown && (totpEnabled || hasPasskeys)}
	count={recoveryCodesLeft}
	codes={codesOf('recovery')}
	{csrf}
	result={form?.section === 'recovery' ? form : null}
/>
<Devices {sessions} {csrf} result={form?.section.startsWith('revoke') ? form : null} />
<SecurityLog events={data.security} />
