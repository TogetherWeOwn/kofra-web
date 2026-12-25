<script lang="ts">
	import CopyProgress from '#lib/components/CopyProgress.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { CopyRun } from '#lib/copy-run.svelte.js';
	import { bytes } from '#lib/format.js';
	import { fileHref } from '#lib/links.js';
	import type { MoveResult } from '#lib/server/files.js';

	const RESULTS: Record<MoveResult, { tone: 'success' | 'warning'; title: string; text?: string }> =
		{
			moved: { tone: 'success', title: 'File moved' },
			kept: {
				tone: 'warning',
				title: 'File copied, another file kept at the old name',
				text: 'That file was stored there during the move, so it was not deleted. The original itself is gone: the new file may be the only copy.'
			},
			'copy-gone': {
				tone: 'warning',
				title: 'Move not finished: check both places',
				text: 'Storage no longer knows the file at the new place as the copy this move made. It may have been replaced or deleted. This step deleted nothing. An earlier try may have deleted the original. Look at both before you delete anything.'
			},
			unconfirmed: {
				tone: 'warning',
				title: 'File copied, original not confirmed',
				text: 'Storage did not say whether it deleted the original, so the new file may be the only copy. A file at the old name proves nothing: it may be another file, stored there since. Open both and compare them. Delete neither until you are sure.'
			}
		};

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

<!-- In a new tab: this page holds the result and the retry, and going back to it would start over. -->
{#snippet places()}
	<p>
		New place: <a href={fileHref(data.toBucket, data.toKey)} target="_blank">{data.toKey}</a> in {data.toBucket}.
		Old place: <a href={fileHref(data.bucket, f.key)} target="_blank">{f.key}</a> in {data.bucket}.
		Each opens in a new tab. A place without a file says so.
	</p>
{/snippet}

<div class="ph">
	<div>
		<h1 class="long">Move {name}</h1>
		<p>The file is copied to its new place, then the original is deleted.</p>
	</div>
</div>

{#if run.done}
	{@const result = RESULTS[run.done.move as MoveResult] ?? RESULTS.unconfirmed}
	<Notice tone={result.tone} title={result.title} live>
		{#if result.text}
			<p>{result.text}</p>
			{@render places()}
		{:else}
			<p>
				It was stored at <a href={fileHref(run.done.bucket, run.done.key)}>{run.done.key}</a> in {run
					.done.bucket}.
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
			The original is deleted only while it is unchanged and the new file is in its place. Do not
			change either file before the move has ended. The bytes pass through the console, so this
			counts as one download and one upload.
		</p>
		<CopyProgress {run} size={f.size} doing="Moving" failed="Not moved" />
		{#if run.failure && run.unsure}
			<Notice tone="warning" title="The original may already be deleted">
				<p>
					The last step got no answer, so the new file may be the only copy. Do not replace or
					delete it before you have checked both places.
				</p>
				{@render places()}
			</Notice>
		{/if}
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
