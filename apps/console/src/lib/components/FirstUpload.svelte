<script lang="ts">
	// The self-serve path's last step: the new key, copy-ready commands that upload a first
	// file with it, and a check that the file arrived. The secret is shown once, here.
	import { resolve } from '$app/paths';
	import CopyButton from './CopyButton.svelte';
	import CopyField from './CopyField.svelte';
	import Notice from './Notice.svelte';
	import {
		awsFirstUpload,
		HELLO_FILE,
		rcloneFirstUpload,
		webdavFirstUpload
	} from '#lib/snippets.js';

	let {
		created,
		webdav = null
	}: {
		created: { id: string; secret: string | null; endpoint: string; bucket: string };
		webdav?: string | null;
	} = $props();

	const POLL_MS = 5_000;
	const POLL_FOR_MS = 10 * 60_000;

	const material = $derived(
		created.secret
			? {
					id: created.id,
					secret: created.secret,
					endpoint: created.endpoint,
					bucket: created.bucket
				}
			: null
	);
	const steps = $derived(
		material
			? [
					{ id: 'file', title: '1. Make a small test file', text: HELLO_FILE },
					{ id: 'rclone', title: '2. Upload it with rclone', text: rcloneFirstUpload(material) },
					{
						id: 'aws',
						title: 'Or upload it with the AWS CLI',
						text: awsFirstUpload(material)
					},
					...(webdav
						? [
								{
									id: 'webdav',
									title: 'Or upload it over WebDAV (needs an app password)',
									text: webdavFirstUpload(webdav, material.bucket)
								}
							]
						: [])
				]
			: []
	);

	let stored = $state(false);
	let checking = $state(false);
	let message = $state('');

	async function check() {
		checking = true;
		try {
			const res = await fetch(resolve('/(app)/start/first-put'), {
				headers: { accept: 'application/json' }
			});
			const body = (await res.json().catch(() => null)) as { stored?: unknown } | null;
			stored = body?.stored === true;
			message = stored
				? ''
				: res.ok
					? 'No file yet. Run one of the commands above.'
					: 'Checking is unavailable for a moment.';
		} catch {
			message = 'Checking is unavailable for a moment.';
		} finally {
			checking = false;
		}
	}

	// Watch for the first file for ten minutes; the button checks again after that.
	$effect(() => {
		const until = Date.now() + POLL_FOR_MS;
		const timer = setInterval(() => {
			if (stored || Date.now() > until) clearInterval(timer);
			else if (!checking && document.visibilityState === 'visible') void check();
		}, POLL_MS);
		return () => clearInterval(timer);
	});
</script>

<Notice tone="warning" title="Copy the secret now" live>
	<p>
		This is the only time the secret is shown. If you lose it, revoke the key and create a new one.
	</p>
</Notice>

<section class="card pad first" aria-labelledby="first-h">
	<h2 id="first-h">Upload your first file to {created.bucket}</h2>
	<CopyField id="key-id" label="Access key ID" value={created.id} />
	{#if material}
		<CopyField id="key-secret" label="Secret access key" value={material.secret} />
		<CopyField id="key-endpoint" label="S3 endpoint" value={material.endpoint} />
		{#each steps as s (s.id)}
			<div class="snip">
				<div class="snip-h">
					<h3 id="step-{s.id}">{s.title}</h3>
					<CopyButton value={s.text} label="Copy: {s.title}" />
				</div>
				<pre class="code-block wrap" aria-labelledby="step-{s.id}">{s.text}</pre>
			</div>
		{/each}
	{/if}
	<div aria-live="polite">
		{#if stored}
			<Notice tone="success" title="Your first file is stored">
				<p>
					<a href={resolve('/(app)/buckets/[bucket]', { bucket: created.bucket })}>
						Open {created.bucket}
					</a>
				</p>
			</Notice>
		{:else}
			<p class="muted">This page checks for the file every few seconds.</p>
			{#if message}<p>{message}</p>{/if}
			<!-- Without JavaScript this reloads /start, which checks once (the secret is not shown again). -->
			<form
				method="GET"
				action={resolve('/(app)/start')}
				onsubmit={(e) => {
					e.preventDefault();
					void check();
				}}
			>
				<input type="hidden" name="check" value="1" />
				<button class="btn-plain" type="submit" disabled={checking}>Check again</button>
			</form>
		{/if}
	</div>
</section>

<style>
	.first h2 {
		font-size: var(--font-size-lg);
	}
	.snip {
		display: grid;
		gap: var(--space-2);
	}
	.snip-h {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-3);
	}
	.wrap {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	h3 {
		font-size: var(--font-size-md);
		font-weight: var(--font-weight-semibold);
	}
</style>
