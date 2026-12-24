<script lang="ts">
	import CopyProgress from '#lib/components/CopyProgress.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { CopyRun } from '#lib/copy-run.svelte.js';
	import { bytes } from '#lib/format.js';
	import { fileHref } from '#lib/links.js';

	let { data } = $props();
	const run = new CopyRun();
	const f = $derived(data.file);
	const name = $derived(f.key.slice(f.key.lastIndexOf('/') + 1));
	const lost = $derived(f.unkept.join(', '));
	let confirm = $state(false);

	function submit(e: SubmitEvent) {
		e.preventDefault();
		const { bucket, toBucket, toKey, token } = data;
		void run.run({ bucket, key: f.key, etag: f.etag, toBucket, toKey, move: { token, confirm } });
	}
</script>

<svelte:head>
	<title>Move {name}: Kofra console</title>
	<meta name="description" content="Confirm that you want to move a file in {data.bucket}." />
</svelte:head>

<div class="ph">
	<div>
		<h1 class="long">Move {name}</h1>
		<p>The file is copied to its new place, then the original is deleted.</p>
	</div>
</div>

{#if run.done}
	<Notice
		tone={run.done.move === 'moved' ? 'success' : 'warning'}
		title={run.done.move === 'moved'
			? 'File moved'
			: run.done.move === 'kept'
				? 'File copied, original kept'
				: 'File copied, original not confirmed'}
		live
	>
		<p>
			It is now at <a href={fileHref(run.done.bucket, run.done.key)}>{run.done.key}</a> in {run.done
				.bucket}.
		</p>
		{#if run.done.move === 'kept'}
			<p>
				The original is still here: it changed during the move, or it could not be deleted. Check it
				before you delete it.
			</p>
		{:else if run.done.move !== 'moved'}
			<p>
				Storage did not confirm that the original was deleted. Reload the folder in a minute to see
				whether it is still there.
			</p>
		{/if}
	</Notice>
	<p><a href={data.folder}>Back to {data.bucket}</a></p>
{:else}
	<section class="card pad" aria-labelledby="move-h">
		<h2 id="move-h">What happens</h2>
		<dl class="kv">
			<dt>Deleted</dt>
			<dd class="mono long">{f.key}</dd>
			<dt>From bucket</dt>
			<dd>{data.bucket}</dd>
			<dt>New file</dt>
			<dd class="mono long">{data.toKey}</dd>
			<dt>In bucket</dt>
			<dd>{data.toBucket}</dd>
			<dt>Size</dt>
			<dd>{bytes(f.size)}</dd>
		</dl>
	</section>
	{#if lost}
		<Notice tone="warning" title="Stored headers will be lost">
			<p>
				The new file keeps the content and type, but not <span class="mono">{lost}</span>. They are
				gone once the original is deleted. Use an S3 tool to keep them.
			</p>
		</Notice>
	{/if}
	<form class="card pad form" onsubmit={submit}>
		<div class="check">
			<input id="confirm" type="checkbox" required bind:checked={confirm} disabled={run.busy} />
			<label for="confirm">
				I understand that the original is deleted{lost ? ' and its stored headers are lost' : ''}.
			</label>
		</div>
		<p class="muted">
			If the content of the original changes during the move, the original is kept. If it is only
			stored again with the same content, it can still be deleted, and its new headers are lost. The
			bytes pass through the console, so this counts as one download and one upload.
		</p>
		<CopyProgress {run} size={f.size} doing="Moving" failed="Not moved" />
		<div class="actions">
			<button class="btn-danger" type="submit" disabled={run.busy}>
				{run.failure ? 'Move again' : 'Move file'}
			</button>
			{#if run.busy}
				<span class="muted">Leaving this page may not stop the move.</span>
			{:else}
				<a href={data.back}>Cancel</a>
			{/if}
		</div>
	</form>
{/if}

<style>
	.long {
		overflow-wrap: anywhere;
	}
</style>
