<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Notice from '#lib/components/Notice.svelte';
	import type { checkoutReturnState } from '#lib/server/checkout.js';

	let {
		status,
		route
	}: {
		status: ReturnType<typeof checkoutReturnState> | 'unavailable';
		route: '/(app)/billing' | '/(app)/start';
	} = $props();
	const checking = $derived(status === 'pending' || status === 'unavailable');
	let finished = $state(false);

	$effect(() => {
		if (!checking || finished) return;
		const deadline = Date.now() + 30_000;
		const limit = setTimeout(() => (finished = true), 30_000);
		let stopped = false;
		let next = setTimeout(check, 3000);

		async function check() {
			if (Date.now() >= deadline) {
				finished = true;
				return;
			}
			if (!document.hidden) await invalidate('console:billing', true).catch(() => undefined);
			if (!stopped) next = setTimeout(check, 3000);
		}

		return () => {
			stopped = true;
			clearTimeout(next);
			clearTimeout(limit);
		};
	});

	const messages = {
		paid: 'Paid storage is available.',
		failed: 'Payment needs attention.',
		unavailable: 'Billing status is unavailable.',
		pending: 'Confirming your payment.'
	};
	const message = $derived(
		status === 'pending' && finished ? 'Payment is still unconfirmed.' : messages[status]
	);
</script>

<Notice tone={status === 'paid' ? 'success' : status === 'failed' || finished ? 'warning' : 'info'}>
	<p role="status">{message}</p>
	{#if status === 'paid' && route === '/(app)/billing' && page.data.canResumeSetup}
		<p><a href={resolve('/(app)/start')}>Continue to upload setup</a></p>
	{:else if status !== 'paid'}
		{#if status === 'unavailable' && page.data.canResumeSetup}
			<p><a href={resolve('/(app)/start')}>Check payment and continue setup</a></p>
		{/if}
		<p>
			<a href={resolve(`${route}?checkout=done`)} data-sveltekit-reload>
				Check payment status again
			</a>
		</p>
	{/if}
	{#if status === 'failed' || (checking && finished)}
		<p><a href={resolve('/(app)/billing')}>Open Billing</a></p>
	{/if}
</Notice>
