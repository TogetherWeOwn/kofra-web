<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { resolve } from '$app/paths';
	import { keyRevokeHref } from '#lib/links.js';
	import { Plus } from '#lib/icons.js';
	import { Button } from '@kofra/ui';
	import CopyField from '#lib/components/CopyField.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { ago, count, date } from '#lib/format.js';
	import { grantSummary } from '#lib/grants.js';
	import { DOCS_URL } from '#lib/nav.js';
	import { REGION } from '#lib/snippets.js';

	let { data } = $props();
	const f = $derived(data.ws.features);
	const full = $derived(f.keyLimit && data.keys.length >= data.limit);
	const own = (id: string) => id === data.ws.consoleKeyId;
</script>

<svelte:head>
	<title>Access keys: Kofra console</title>
	<meta
		name="description"
		content="Create and revoke the access keys S3 tools use to reach your buckets."
	/>
</svelte:head>

<div class="ph">
	<div>
		<h1>Access keys</h1>
		<p>Keys let S3 tools reach your buckets. The secret is shown once, when you create the key.</p>
	</div>
	<div class="ph-act">
		{#if full}
			<Button disabled>Create access key</Button>
		{:else}
			<Button href={resolve('/(app)/keys/new')}>
				<Icon icon={Plus} />Create access key
			</Button>
		{/if}
	</div>
</div>

{#if data.revoked}
	<Notice tone="success" title="Key revoked" live>
		<p>Requests signed with {data.revoked} are refused from now on.</p>
	</Notice>
{/if}
{#if data.more}
	<Notice tone="info" title="Not every key is shown">
		<p>
			This workspace has more access keys than this page can list. A key that is missing here still
			works unless you revoked it.
		</p>
	</Notice>
{/if}
{#if full}
	<Notice tone="warning" title="Key limit reached">
		<p>A workspace can have {data.limit} active keys. Revoke one to create another.</p>
	</Notice>
{/if}

<section class="card pad conn" aria-labelledby="ep-h">
	<h2 id="ep-h" class="sr-only">Connection details</h2>
	<CopyField id="endpoint" label="S3 endpoint" value={data.endpoint} />
	<CopyField id="region" label="Region" value={REGION} />
	{#if data.mode === 'live' || data.mode === 'live-fake'}
		<p class="upload-guide">
			For your first upload, use a key with write access to the destination bucket and enable
			path-style addressing in your S3 client. Follow the
			<a href={`${DOCS_URL}/aws-cli#profile`} rel="external">AWS CLI setup</a>
			or the
			<a href={`${DOCS_URL}/rclone#remote`} rel="external">rclone setup</a>.
		</p>
	{/if}
</section>

<section class="card" aria-labelledby="keys-h">
	<div class="card-bar">
		<h2 id="keys-h" class="h3">Active keys</h2>
		<p class="muted">
			{count(data.keys.length)}{data.more ? '+' : ''}{#if f.keyLimit}&nbsp;of {count(
					data.limit
				)}{/if}
		</p>
	</div>
	{#if data.keys.length}
		<div class="table-wrap">
			<table class="tbl">
				<thead>
					<tr>
						{#if f.keyNames}
							<th scope="col">Name</th>
							<th scope="col" class="hs">Key ID</th>
						{:else}
							<th scope="col">Key ID</th>
						{/if}
						<th scope="col">Access</th>
						<th scope="col" class="hs">Created</th>
						{#if f.keyNames}<th scope="col" class="hs">Last used</th>{/if}
						<th scope="col"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody>
					{#each data.keys as k (k.id)}
						<tr>
							{#if f.keyNames}
								<th scope="row"><span class="key-name">{k.name ?? 'Unnamed key'}</span></th>
								<td class="hs mono">{k.id}</td>
							{:else}
								<th scope="row" class="mono">{k.id}</th>
							{/if}
							<td class="wrap-cell">{grantSummary(k.grants)}</td>
							<td class="hs">{date(k.created_at)}</td>
							{#if f.keyNames}
								<td class="hs">{k.last_used_at ? ago(k.last_used_at) : 'Never'}</td>
							{/if}
							<td class="act">
								{#if own(k.id)}
									<span class="muted">Used by this console</span>
								{:else}
									<a
										class="link-danger"
										href={keyRevokeHref(k.id)}
										aria-label="Revoke key {k.name ?? k.id}"
									>
										Revoke
									</a>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else if !data.more}
		<div class="empty">
			<p>No access keys yet.</p>
			<Button href={resolve('/(app)/keys/new')}>
				<Icon icon={Plus} />Create access key
			</Button>
		</div>
	{/if}
</section>

<style>
	.key-name {
		display: block;
		width: max-content;
		max-width: 12em;
		white-space: normal;
		overflow-wrap: anywhere;
	}

	.conn {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4) var(--space-10);
	}
	.conn > :global(*) {
		margin-top: 0 !important;
	}
	.upload-guide {
		flex-basis: 100%;
	}
	.empty {
		padding: var(--space-8) var(--space-4);
		display: grid;
		gap: var(--space-4);
		justify-items: start;
	}
</style>
