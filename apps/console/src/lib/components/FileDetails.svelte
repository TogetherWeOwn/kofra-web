<script lang="ts">
	import { Button } from '@kofra/ui';
	import type { PageData } from '../../routes/(app)/buckets/[bucket]/file/$types.js';
	import { untrack } from 'svelte';
	import CopyProgress from '#lib/components/CopyProgress.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { CopyRun } from '#lib/copy-run.svelte.js';
	import { bytes, dateTime } from '#lib/format.js';
	import { Download, Trash2 } from '#lib/icons.js';
	import { downloadHref, fileDeleteHref, fileHref, fileMoveAction } from '#lib/links.js';
	import { validKey } from '#lib/paths.js';

	let { data }: { data: PageData } = $props();
	const f = $derived(data.file);
	const name = $derived(f.key.slice(f.key.lastIndexOf('/') + 1));

	let toBucket = $state(untrack(() => data.bucket));
	let toKey = $state(untrack(() => data.file.key));
	const run = new CopyRun();

	const same = $derived(toBucket === data.bucket && toKey === f.key);
	const invalid = $derived(toKey !== '' && !validKey(toKey));

	function submit(e: SubmitEvent) {
		// Move goes on to its confirmation page.
		if ((e.submitter as HTMLButtonElement | null)?.value === 'move') return;
		e.preventDefault();
		if (same || !validKey(toKey)) return;
		void run.run({ bucket: data.bucket, key: f.key, etag: f.etag, toBucket, toKey, move: null });
	}
</script>

<svelte:head>
	<title>{name}: Kofra console</title>
	<meta name="description" content="Details of a file in the bucket {data.bucket}." />
</svelte:head>

<div class="ph">
	<div>
		<h1 class="long">{name}</h1>
		<p><a href={data.back}>Back to the file list</a></p>
	</div>
	<div class="ph-act">
		<a class="btn-plain" href={downloadHref(data.bucket, f.key)} data-sveltekit-reload>
			<Icon icon={Download} class="icon" />Download
		</a>
		{#if data.canWrite}
			<a class="btn-plain link-danger" href={fileDeleteHref(data.bucket, f.key, data.cursor)}>
				<Icon icon={Trash2} class="icon" />Delete
			</a>
		{/if}
	</div>
</div>

{#if run.done}
	<Notice tone="success" title="File copied" live>
		<p>
			It is now at <a href={fileHref(run.done.bucket, run.done.key)}>{run.done.key}</a> in {run.done
				.bucket}.
		</p>
	</Notice>
{/if}

<section class="card pad" aria-labelledby="details-h">
	<h2 id="details-h">Details</h2>
	<dl class="kv">
		<dt>Bucket</dt>
		<dd>{data.bucket}</dd>
		<dt>Full name</dt>
		<dd class="mono long">{f.key}</dd>
		<dt>Size</dt>
		<dd>{bytes(f.size)}</dd>
		<dt>Type</dt>
		<dd class="mono">{f.type || '–'}</dd>
		<dt>Modified</dt>
		<dd>{f.modified ? dateTime(f.modified) : '–'}</dd>
		<dt>ETag</dt>
		<dd class="mono long">{f.etag || '–'}</dd>
	</dl>
</section>

{#if data.canWrite}
	<form class="card pad form" onsubmit={submit}>
		<input type="hidden" name="key" value={f.key} />
		{#if data.cursor}<input type="hidden" name="cursor" value={data.cursor} />{/if}
		<h2>Copy, move or rename</h2>
		<p class="muted">
			To rename the file, change its name and choose Move; the next page asks you to confirm. A file
			with the same name is never replaced. The bytes pass through the console, so this counts as
			one download and one upload.
		</p>
		{#if f.unkept.length}
			<Notice tone="warning" title="Some stored headers are not copied">
				<p>
					The new file keeps the content and type, but not <span class="mono"
						>{f.unkept.join(', ')}</span
					>. Use an S3 tool to keep them.
				</p>
			</Notice>
		{/if}
		<div class="field">
			<label for="to-bucket">Bucket</label>
			<select
				class="input"
				id="to-bucket"
				name="to_bucket"
				bind:value={toBucket}
				disabled={run.busy}
			>
				{#each [...new Set([data.bucket, ...data.buckets])] as b (b)}
					<option value={b}>{b}</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="to-key">Full name</label>
			<input
				class="input mono"
				id="to-key"
				name="to_key"
				autocomplete="off"
				spellcheck="false"
				required
				bind:value={toKey}
				disabled={run.busy}
				aria-invalid={invalid ? 'true' : undefined}
				aria-describedby="to-key-help"
			/>
			<p id="to-key-help" class={invalid ? 'err' : 'muted'}>
				{invalid
					? 'That file name or path is not allowed.'
					: 'Use / between folders, for example reports/2026/summary.pdf.'}
			</p>
		</div>
		<CopyProgress {run} size={f.size} doing="Copying" failed="Not copied" />
		<div class="actions">
			<Button type="submit" value="copy" disabled={run.busy || same || invalid}>
				{run.failure ? 'Copy again' : 'Copy'}
			</Button>
			<button
				class="btn-plain"
				type="submit"
				value="move"
				formmethod="get"
				formaction={fileMoveAction(data.bucket)}
				disabled={run.busy || same || invalid}
			>
				Move
			</button>
		</div>
	</form>
{/if}

<style>
	.long {
		overflow-wrap: anywhere;
	}
</style>
