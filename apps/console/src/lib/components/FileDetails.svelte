<script lang="ts">
	import { Button } from '@kofra/ui';
	import type { PageData } from '../../routes/(app)/buckets/[bucket]/file/$types.js';
	import { onDestroy, untrack } from 'svelte';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { bytes, dateTime } from '#lib/format.js';
	import { Download, Trash2 } from '#lib/icons.js';
	import { downloadHref, fileDeleteHref, fileHref } from '#lib/links.js';
	import { validKey } from '#lib/paths.js';
	import { copy, type Transfer } from '#lib/transfer.js';

	let { data }: { data: PageData } = $props();
	const f = $derived(data.file);
	const name = $derived(f.key.slice(f.key.lastIndexOf('/') + 1));

	let toBucket = $state(untrack(() => data.bucket));
	let toKey = $state(untrack(() => data.file.key));
	let sent = $state(0);
	let busy = $state<'copy' | 'move' | null>(null);
	let failure = $state<{ message: string; move: boolean } | null>(null);
	let done = $state<{ bucket: string; key: string; move: boolean; moved: boolean } | null>(null);
	let transfer: Transfer | null = null;
	/** What `transfer` was made for: another try goes on with it only if nothing was edited. */
	let made = '';
	let stopped = false;

	const same = $derived(toBucket === data.bucket && toKey === f.key);
	const invalid = $derived(toKey !== '' && !validKey(toKey));

	function leave() {
		stopped = true;
		transfer?.discard();
	}
	onDestroy(leave);

	async function run(move: boolean) {
		if (busy || same || !validKey(toKey)) return;
		const request = { bucket: data.bucket, key: f.key, etag: f.etag, toBucket, toKey, move };
		const id = JSON.stringify(request);
		if (!transfer || made !== id) {
			transfer?.discard();
			transfer = copy(request, page.data.csrf as string | undefined);
			made = id;
			sent = 0;
		}
		busy = move ? 'move' : 'copy';
		failure = done = null;
		const mine = transfer;
		try {
			const answer = await mine.run((n) => (sent = n));
			transfer = null;
			done = { bucket: toBucket, key: toKey, move, moved: answer.moved === true };
		} catch (err) {
			if (stopped) return;
			failure = { message: err instanceof Error ? err.message : 'It did not work.', move };
		}
		busy = null;
	}
</script>

<svelte:head>
	<title>{name}: Kofra console</title>
	<meta name="description" content="Details of a file in the bucket {data.bucket}." />
</svelte:head>

<svelte:window
	onbeforeunload={(e) => {
		if (busy) e.preventDefault();
	}}
	onpagehide={leave}
	onpageshow={(e) => {
		if (e.persisted && stopped) location.reload();
	}}
/>

<div class="ph">
	<div>
		<h1 class="long">{name}</h1>
		<p><a href={data.back}>Back to the file list</a></p>
	</div>
	{#if !done?.moved}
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
	{/if}
</div>

{#if done}
	<Notice
		tone={done.move && !done.moved ? 'warning' : 'success'}
		title={done.moved ? 'File moved' : 'File copied'}
		live
	>
		<p>
			It is now at <a href={fileHref(done.bucket, done.key)}>{done.key}</a> in {done.bucket}.
		</p>
		{#if done.move && !done.moved}
			<p>
				The original is still here: it changed during the move, or it could not be deleted. Check it
				before you delete it.
			</p>
		{/if}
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

{#if data.canWrite && !done?.moved}
	<form
		class="card pad form"
		onsubmit={(e) => {
			e.preventDefault();
			const button = (e.submitter ?? null) as HTMLButtonElement | null;
			void run(button?.value === 'move');
		}}
	>
		<h2>Copy, move or rename</h2>
		<p class="muted">
			To rename the file, change its name and choose Move. A file with the same name is never
			replaced. The bytes pass through the console, so this counts as one download and one upload.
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
			<select class="input" id="to-bucket" bind:value={toBucket} disabled={busy !== null}>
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
				autocomplete="off"
				spellcheck="false"
				required
				bind:value={toKey}
				disabled={busy !== null}
				aria-invalid={invalid ? 'true' : undefined}
				aria-describedby="to-key-help"
			/>
			<p id="to-key-help" class={invalid ? 'err' : 'muted'}>
				{invalid
					? 'That file name or path is not allowed.'
					: 'Use / between folders, for example reports/2026/summary.pdf.'}
			</p>
		</div>
		{#if busy}
			<progress max={f.size || 1} value={sent || undefined} aria-label="Progress"></progress>
		{/if}
		<p role="status" class:err={failure !== null}>
			{#if busy}
				{busy === 'move' ? 'Moving' : 'Copying'}{sent
					? `: ${bytes(sent)} of ${bytes(f.size)}`
					: ''}. Keep this page open.
			{:else if failure}
				{failure.move ? 'Not moved' : 'Not copied'}: {failure.message}
			{/if}
		</p>
		<div class="actions">
			<Button type="submit" value="copy" disabled={busy !== null || same || invalid}>
				{failure && !failure.move ? 'Copy again' : 'Copy'}
			</Button>
			<button
				class="btn-plain"
				type="submit"
				value="move"
				disabled={busy !== null || same || invalid}
			>
				{failure?.move ? 'Move again' : 'Move'}
			</button>
		</div>
	</form>
{/if}

<style>
	.long {
		overflow-wrap: anywhere;
	}
	progress {
		width: 100%;
		accent-color: var(--color-accent);
	}
</style>
