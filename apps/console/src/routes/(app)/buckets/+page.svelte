<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { resolve } from '$app/paths';
	import { bucketConnectHref, bucketDeleteHref, bucketHref, bucketsPageHref } from '#lib/links.js';
	import { Database, Plus } from '#lib/icons.js';
	import { Button } from '@kofra/ui';
	import CreateBucketForm from '#lib/components/CreateBucketForm.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { bytes, count, date } from '#lib/format.js';

	let { data, form } = $props();
	const canCreate = $derived(data.ws.features.createBuckets);
	const total = $derived(data.buckets.reduce((n, b) => n + b.stored_bytes, 0));
</script>

<svelte:head>
	<title>Buckets: Kofra console</title>
	<meta
		name="description"
		content="Create, browse and delete the buckets in your Kofra workspace."
	/>
</svelte:head>

<div class="ph">
	<div>
		<h1>Buckets</h1>
		<p>A bucket holds files. Reach it with any S3 tool, or browse it here.</p>
	</div>
	{#if canCreate}
		<div class="ph-act">
			<Button href={resolve('/(app)/buckets?create')}>
				<Icon icon={Plus} />Create bucket
			</Button>
		</div>
	{/if}
</div>

{#if (data.create && canCreate) || form?.problem}<CreateBucketForm {form} />{/if}

{#if data.deleted}
	<Notice tone="success" title="Bucket deleted" live>
		<p>The bucket {data.deleted} is gone.</p>
	</Notice>
{/if}

{#if data.countsCapped}
	<Notice tone="warning" title="Incomplete figures">
		<p>
			This workspace has more buckets than the console can add up. Some sizes and file counts below
			show 0, and some buckets that are not open in the console are missing.
		</p>
	</Notice>
{/if}

<section class="card" aria-labelledby="list-h">
	<div class="card-bar">
		<h2 id="list-h" class="h3">All buckets</h2>
		<p class="muted">
			{count(data.buckets.length)}{data.next ? '+' : ''} bucket{data.buckets.length === 1
				? ''
				: 's'}{#if !data.paged && !data.next && !data.countsCapped}, {bytes(total)} stored{/if}
		</p>
	</div>
	{#if data.buckets.length}
		<div class="table-wrap">
			<table class="tbl">
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col" class="num">Size</th>
						<th scope="col" class="num hs">Files</th>
						<th scope="col" class="hs">Created</th>
						<th scope="col"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.buckets as b (b.name)}
						<tr>
							<th scope="row">
								<a class="cell-link" href={bucketHref(b.name)}>
									<Icon icon={Database} class="icon" />{b.name}
								</a>
							</th>
							<td class="num">{bytes(b.stored_bytes)}</td>
							<td class="num hs">{count(b.object_count)}</td>
							<td class="hs">{date(b.created_at)}</td>
							<td class="act">
								{#if data.protectedBuckets.includes(b.name)}
									<span class="muted">Protected</span>
								{:else if data.ws.features.deleteBuckets}
									<a
										class="link-danger"
										href={bucketDeleteHref(b.name)}
										aria-label="Delete bucket {b.name}"
									>
										Delete
									</a>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if data.next || data.paged}
			<p class="pager">
				{#if data.paged}<a href={resolve('/(app)/buckets')}>First page</a>{/if}
				{#if data.next}<a href={bucketsPageHref(data.next)}>Next page</a>{/if}
			</p>
		{/if}
	{:else}
		<div class="empty">
			{#if canCreate}
				<p>No buckets yet. Create one to start storing files.</p>
				<Button href={resolve('/(app)/buckets?create')}>
					<Icon icon={Plus} />Create bucket
				</Button>
			{:else}
				<p>No buckets yet. An owner, admin or member of the workspace can create one.</p>
			{/if}
		</div>
	{/if}
</section>

{#if data.others.length}
	<section class="card" aria-labelledby="other-h">
		<div class="card-bar">
			<h2 id="other-h" class="h3">Not open in the console</h2>
			<p class="muted">
				These buckets are in your workspace, but the console has no access to them yet. Apps and
				tools that use them are not affected.
			</p>
		</div>
		<div class="table-wrap">
			<table class="tbl">
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col" class="num">Size</th>
						<th scope="col" class="num hs">Files</th>
						<th scope="col"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.others as b (b.name)}
						<tr>
							<th scope="row">
								<span class="cell-plain"><Icon icon={Database} class="icon" />{b.name}</span>
							</th>
							<td class="num">{bytes(b.stored_bytes)}</td>
							<td class="num hs">{count(b.object_count)}</td>
							<td class="act">
								<a href={bucketConnectHref(b.name)} aria-label="Open {b.name} in the console">
									Open
								</a>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<style>
	.cell-plain {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
	}
	.cell-plain :global(.icon) {
		color: var(--color-muted);
	}
	.empty {
		padding: var(--space-8) var(--space-4);
		display: grid;
		gap: var(--space-4);
		justify-items: start;
	}
	.pager {
		display: flex;
		gap: var(--space-4);
		padding: var(--space-3) var(--space-4);
		border-top: 1px solid var(--color-line);
	}
</style>
