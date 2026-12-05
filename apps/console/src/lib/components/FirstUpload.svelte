<script lang="ts">
	// The self-serve path's last step: commands for a new or previously saved key,
	// and a check that the first file arrived.
	import { resolve } from '$app/paths';
	import CopyButton from './CopyButton.svelte';
	import CopyField from './CopyField.svelte';
	import Notice from './Notice.svelte';
	import { awsFirstUpload, rcloneFirstUpload, webdavFirstUpload } from '#lib/snippets.js';

	let {
		upload,
		webdav = null
	}: {
		upload: {
			id: string;
			secret?: string;
			endpoint: string;
			bucket: string;
			replaced?: boolean;
		};
		webdav?: string | null;
	} = $props();

	const POLL_MS = 5_000;
	const POLL_FOR_MS = 10 * 60_000;

	const target = $derived({ id: upload.id, endpoint: upload.endpoint, bucket: upload.bucket });
	const steps = $derived([
		{ id: 'rclone', title: 'Upload a test file with rclone', text: rcloneFirstUpload(target) },
		{ id: 'aws', title: 'Or with the AWS CLI', text: awsFirstUpload(target) },
		...(webdav
			? [
					{
						id: 'webdav',
						title: 'Or over WebDAV (needs an app password)',
						text: webdavFirstUpload(webdav, target.bucket)
					}
				]
			: [])
	]);

	let stored = $state(false);
	let signedOut = $state(false);
	let checking = $state(false);
	let message = $state('');

	async function check() {
		checking = true;
		try {
			const res = await fetch(resolve('/(app)/start/first-put'), {
				headers: { accept: 'application/json' }
			});
			if (res.status === 401) {
				signedOut = true;
				return;
			}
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
			if (stored || signedOut || Date.now() > until) clearInterval(timer);
			else if (!checking && document.visibilityState === 'visible') void check();
		}, POLL_MS);
		return () => clearInterval(timer);
	});
</script>

{#if upload.secret}
	<Notice tone="warning" title="Copy the secret now" live>
		<p>
			This is the only time the secret is shown. If you lose it, revoke the key and create a new
			one. The commands below ask for it, so it stays out of your shell history.
		</p>
		{#if upload.replaced}
			<p>The earlier key for this bucket was revoked. Use this one.</p>
		{/if}
	</Notice>
{/if}

<section class="card pad first" aria-labelledby="first-h">
	<h2 id="first-h">Upload your first file to {upload.bucket}</h2>
	{#if !upload.secret}
		<p>Use the secret you saved for this key when rclone or the AWS CLI prompts for it.</p>
	{/if}
	<CopyField id="key-id" label="Access key ID" value={upload.id} />
	{#if upload.secret}<CopyField
			id="key-secret"
			label="Secret access key"
			value={upload.secret}
		/>{/if}
	<CopyField id="key-endpoint" label="S3 endpoint" value={upload.endpoint} />
	<p class="muted">
		Run one command in a macOS, Linux or WSL terminal. Install
		<a href="https://rclone.org/install/" rel="external">rclone</a>
		or the
		<a
			href="https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
			rel="external"
		>
			AWS CLI
		</a>
		first.{#if webdav}
			The WebDAV command needs only curl.{/if}
	</p>
	{#each steps as s (s.id)}
		<div class="snip">
			<div class="snip-h">
				<h3 id="step-{s.id}">{s.title}</h3>
				<CopyButton value={s.text} label="Copy: {s.title}" />
			</div>
			<pre class="code-block wrap" aria-labelledby="step-{s.id}">{s.text}</pre>
		</div>
	{/each}
	<div aria-live="polite">
		{#if stored}
			<Notice tone="success" title="Your first file is stored">
				<p>
					{#if upload.secret}
						<a href={resolve('/(app)/buckets/[bucket]', { bucket: upload.bucket })}>
							Open {upload.bucket}
						</a>
					{:else}
						<a href={resolve('/(app)/buckets')}>Open your buckets</a>
					{/if}
				</p>
			</Notice>
		{:else if signedOut}
			<Notice tone="info" title="You are signed out">
				<p>
					<a href="{resolve('/(auth)/sign-in')}?next=%2Fstart"> Sign in </a> to check for your first file.
				</p>
			</Notice>
		{:else}
			<p class="muted">This page checks for the file every few seconds.</p>
			{#if message}<p>{message}</p>{/if}
			<!-- Without JavaScript this reloads /start, which checks once (the secret is not shown again). -->
			<form
				method="GET"
				action={resolve('/(app)/start')}
				aria-label="Check for your first file"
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
