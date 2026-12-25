<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import {
		bucketConnectHref,
		bucketDeleteHref,
		bucketHref,
		bucketKeyHref,
		bucketPageHref,
		deleteFilesAction,
		downloadHref,
		fileHref
	} from '#lib/links.js';
	import { Download, File as FileIcon, Folder, Trash2 } from '#lib/icons.js';
	import Notice from '#lib/components/Notice.svelte';
	import Uploader from '#lib/components/Uploader.svelte';
	import { bytes, count, date, dateTime } from '#lib/format.js';
	import { validKey } from '#lib/paths.js';

	let { data: loaded } = $props();
	// The uploader puts a newer list here; the page's next load takes over again.
	let data = $derived(loaded);
	const b = $derived(data.bucket);
	const empty = $derived(data.listing.folders.length === 0 && data.listing.files.length === 0);
	const parent = $derived(
		data.folders.length > 1 ? data.folders[data.folders.length - 2]!.prefix : ''
	);
	const cols = $derived(data.canDelete ? 6 : 5);
	const r = $derived(data.removed);
	const plural = (n: number, word: string) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
</script>

<svelte:head>
	<title>{b.name}: Kofra console</title>
	<meta
		name="description"
		content="Browse, upload and download the files in the bucket {b.name}."
	/>
</svelte:head>

<div class="ph">
	<div>
		<h1>{b.name}</h1>
		<p>
			{#if data.countsCapped}
				Size unavailable: this workspace has more buckets than the console can add up.
			{:else}
				{bytes(b.stored_bytes)} in {plural(b.object_count, 'file')}{data.countsComplete
					? ''
					: ' so far (still being counted)'}.
			{/if}
			Created {date(b.created_at)}.
		</p>
	</div>
	{#if data.canDeleteBucket}
		<div class="ph-act">
			<a class="btn-plain link-danger" href={bucketDeleteHref(b.name)}>Delete bucket</a>
		</div>
	{/if}
</div>

{#if data.created}
	<Notice tone="success" title="Bucket created" live>
		<p>
			{data.canWrite ? 'Upload files below, or point' : 'Point'} an S3 tool at it with an
			<a href={bucketKeyHref(b.name)}>access key for this bucket</a>.
		</p>
	</Notice>
{/if}

{#if r.deleted || r.skipped || r.unconfirmed}
	<Notice
		tone={r.unconfirmed ? 'warning' : r.deleted ? 'success' : 'info'}
		title={r.deleted ? 'Files deleted' : r.unconfirmed ? 'Not confirmed' : 'No files deleted'}
		live
	>
		{#if r.deleted || !r.unconfirmed}<p>{plural(r.deleted, 'file')} deleted.</p>{/if}
		{#if r.skipped}
			<p>
				{plural(r.skipped, 'file')} kept: changed after you confirmed, or already gone.
			</p>
		{/if}
		{#if r.unconfirmed}
			<p>
				Storage did not confirm the delete of {plural(r.unconfirmed, 'file')}. Reload the list in a
				minute, and delete again what is still there.
			</p>
		{/if}
	</Notice>
{/if}

{#if data.access === 'read'}
	<Notice tone="info" title="Browse and download only">
		<p>
			{#if data.connect}
				The console cannot change anything in this bucket.
				<a href={bucketConnectHref(b.name)}>Allow uploads and deletes</a>
			{:else}
				Your role can open and download files, not change them. Ask an owner or admin of the
				workspace for the member role.
			{/if}
		</p>
	</Notice>
{/if}

{#if data.canWrite}<Uploader
		bucket={b.name}
		prefix={data.prefix}
		sample={data.sample}
		canOpen={data.canOpen}
		onlist={(list) => (data = { ...data, ...list })}
	/>{/if}

<section class="card" aria-labelledby="files-h">
	<div class="card-bar">
		<h2 id="files-h" class="h3">{data.prefix ? `Files in ${data.prefix}` : 'Files'}</h2>
		{#if data.sample}<p class="muted">Sample files: the demo shows a few per bucket.</p>{/if}
	</div>
	<form method="GET" action={deleteFilesAction(b.name)} id="selection">
		<input type="hidden" name="prefix" value={data.prefix} />
		{#if data.cursor}<input type="hidden" name="cursor" value={data.cursor} />{/if}
	</form>
	<div class="table-wrap">
		<table class="tbl">
			<thead>
				<tr>
					{#if data.canDelete}<th scope="col" class="sel">
							<span class="sr-only">Select</span>
						</th>{/if}
					<th scope="col">Name</th>
					<th scope="col" class="num">Size</th>
					<th scope="col" class="hs">Type</th>
					<th scope="col" class="hs">Modified</th>
					<th scope="col"><span class="sr-only">Download</span></th>
				</tr>
			</thead>
			<tbody>
				{#if data.prefix}
					<tr>
						<th scope="row" colspan={cols}>
							<a class="cell-link" href={bucketHref(b.name, parent)}>
								<Icon icon={Folder} class="icon" />Up one level
							</a>
						</th>
					</tr>
				{/if}
				{#each data.listing.folders as f (f.prefix)}
					<tr>
						{#if data.canDelete}<td class="sel"></td>{/if}
						<th scope="row">
							<a class="cell-link" href={bucketHref(b.name, f.prefix)}>
								<Icon icon={Folder} class="icon" />{f.name}/
							</a>
						</th>
						<td class="num muted">–</td>
						<td class="hs muted">Folder</td>
						<td class="hs muted">–</td>
						<td class="act"></td>
					</tr>
				{/each}
				{#each data.listing.files as f (f.key)}
					<tr>
						{#if data.canDelete}
							<td class="sel">
								{#if validKey(f.key)}
									<input
										type="checkbox"
										name="key"
										value={f.key}
										form="selection"
										aria-label="Select {f.name}"
									/>
								{/if}
							</td>
						{/if}
						<th scope="row" class="wrap-cell">
							{#if data.canOpen && validKey(f.key)}
								<a class="cell-link" href={fileHref(b.name, f.key, data.cursor)}>
									<Icon icon={FileIcon} class="icon" />{f.name}
								</a>
							{:else}
								<span class="fname"><Icon icon={FileIcon} class="icon" />{f.name}</span>
							{/if}
						</th>
						<td class="num">{bytes(f.size)}</td>
						<td class="hs mono">{f.type || '–'}</td>
						<td class="hs">{f.modified ? dateTime(f.modified) : '–'}</td>
						<td class="act">
							{#if validKey(f.key)}
								<a
									class="btn-plain btn-sm"
									href={downloadHref(b.name, f.key)}
									aria-label="Download {f.name}"
									data-sveltekit-reload
								>
									<Icon icon={Download} class="icon" />Download
								</a>
							{/if}
						</td>
					</tr>
				{/each}
				{#if empty}
					<tr><td colspan={cols} class="muted">This folder is empty.</td></tr>
				{/if}
			</tbody>
		</table>
	</div>
	{#if data.canDelete || data.listing.next || data.cursor}
		<div class="card-foot">
			{#if data.canDelete && data.listing.files.length}
				<button class="btn-plain btn-sm link-danger" type="submit" form="selection">
					<Icon icon={Trash2} class="icon" />Delete selected
				</button>
				<span class="muted small">Up to {data.maxDelete} files at a time.</span>
			{/if}
			<span class="pager">
				{#if data.cursor}<a href={bucketHref(b.name, data.prefix)}>First page</a>{/if}
				{#if data.listing.next}
					<a href={bucketPageHref(b.name, data.prefix, data.listing.next)}>Next page</a>
				{/if}
			</span>
		</div>
	{/if}
</section>

<style>
	.fname {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
	}
	.fname :global(.icon) {
		color: var(--color-muted);
	}
	.sel {
		width: 44px;
	}
	.sel input {
		width: 18px;
		height: 18px;
		accent-color: var(--color-accent);
	}
	.card-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-line);
	}
	.small {
		font-size: var(--font-size-sm);
		margin-right: auto;
	}
	.pager {
		display: inline-flex;
		gap: var(--space-4);
		margin-left: auto;
	}
</style>
