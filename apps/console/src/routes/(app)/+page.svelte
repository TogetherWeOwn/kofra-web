<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { Plus } from '#lib/icons.js';
	import { Button } from '@kofra/ui';
	import Notice from '#lib/components/Notice.svelte';
	import CopyField from '#lib/components/CopyField.svelte';
	import CreateBucketForm from '#lib/components/CreateBucketForm.svelte';
	import UsageTile from '#lib/components/UsageTile.svelte';
	import { describeEvent } from '#lib/events.js';
	import { bucketHref } from '#lib/links.js';
	import { ago, bytes, count, dateTime, percent } from '#lib/format.js';
	import { REGION } from '#lib/snippets.js';

	let { data, form } = $props();
	const f = $derived(data.ws.features);
	const u = $derived(data.usage);
	const dl = $derived(u?.downloads);
	const firstBucket = $derived(data.bucketCount === 0 && !data.moreBuckets);
	const finishSetup = $derived(
		data.canResumeSetup && data.countsComplete && !data.countsCapped && u?.object_count === 0
	);
	let wasSettingUp = $state(false);

	$effect(() => {
		if (!data.settingUp) return;
		wasSettingUp = true;
		const until = Date.now() + 60_000;
		const cancel = new AbortController();
		let timer = setTimeout(checkSetup, 3000);

		async function checkSetup() {
			// A tab left open must not keep the session active indefinitely.
			if (Date.now() >= until) return;
			if (document.hidden) {
				timer = setTimeout(checkSetup, 3000);
				return;
			}
			const response = await fetch(resolve('/(app)/workspace-status'), {
				redirect: 'manual',
				signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(3000)])
			}).catch(() => undefined);
			if (cancel.signal.aborted) return;
			if (response?.status === 204) {
				await invalidateAll().catch(() => undefined);
				if (!cancel.signal.aborted) timer = setTimeout(checkSetup, 3000);
				return;
			}
			if (!response || response.status === 202 || response.status >= 500)
				timer = setTimeout(checkSetup, 3000);
		}

		return () => {
			clearTimeout(timer);
			cancel.abort();
		};
	});
</script>

<svelte:head>
	<title>Overview: Kofra console</title>
	<meta name="description" content="Storage, uploads and downloads for your Kofra workspace." />
</svelte:head>

<p class="sr-only" role="status">
	{wasSettingUp && !data.settingUp ? 'Your workspace is ready.' : ''}
</p>
{#if data.settingUp}
	<h1>Overview</h1>
	<Notice tone="info">
		<p>Your workspace is being set up. This usually takes a few seconds.</p>
		<p>
			<a href={resolve('/(app)')} data-sveltekit-reload>Check setup status</a>
		</p>
	</Notice>
{:else if u && dl && data.account}
	<div class="ph">
		<div>
			<h1>Overview</h1>
			<p>
				Updated {dateTime(u.as_of)}.
				{#if data.countsCapped}
					Stored amounts and file counts leave some buckets out: this workspace has more buckets
					than the console can add up.
				{/if}
				{#if !data.countsComplete}
					Stored amounts are still being recounted and may be low for a while.{/if}
			</p>
		</div>
		<div class="ph-act">
			{#if f.createBuckets && !firstBucket && !form?.problem}
				<Button href={resolve('/(app)/buckets?create')}>
					<Icon icon={Plus} />Create bucket
				</Button>
			{/if}
			<Button href={resolve('/(app)/keys/new')} variant="secondary">
				<Icon icon={Plus} />Create access key
			</Button>
		</div>
	</div>
	{#if finishSetup}
		<Notice tone="info" title="No files stored yet">
			<p>
				Get started walks you through your plan, a bucket with its access key, and a first upload.
			</p>
			<p><a href={resolve('/(app)/start')}>Continue to Get started</a></p>
		</Notice>
	{/if}
	{#if (f.createBuckets && firstBucket) || form?.problem}<CreateBucketForm
			{form}
			{firstBucket}
		/>{/if}

	<ul class="tiles">
		<UsageTile
			label="Stored"
			measured
			used={u.stored_bytes}
			limit={u.storage_limit_bytes}
			meterLabel="Storage used of the plan"
			noLimit={data.ws.kind === 'live' ? 'Storage limit unavailable' : undefined}
		/>
		{#if f.traffic}
			<UsageTile
				label="Uploads, last 24 hours"
				measured={u.upload_24h.measured}
				used={u.upload_24h.used_bytes}
				limit={u.upload_24h.limit_bytes}
				meterLabel="Uploads used of the 24-hour limit"
				detail="{bytes(u.upload_24h.remaining_bytes ?? 0)} left until {dateTime(
					u.upload_24h.resets_at
				)}"
			/>
			<UsageTile
				label="Downloads this month"
				measured={dl.measured}
				used={dl.used_bytes}
				limit={dl.allowance_bytes}
				meterLabel="Downloads used of the included allowance"
				detail={dl.allowance_bytes === null
					? undefined
					: `${percent(dl.used_bytes, dl.allowance_bytes)} of ${bytes(dl.allowance_bytes)} included`}
				noLimit="No download allowance applies"
			/>
		{/if}
		<li class="tile">
			<p class="tile-l">Files</p>
			<p class="tile-v">{count(u.object_count)}</p>
			<p class="tile-s">
				In {count(data.bucketCount)}{data.moreBuckets || data.countsCapped ? '+' : ''} bucket{data.bucketCount ===
				1
					? ''
					: 's'}, with
				{count(data.keyCount)}{data.moreKeys ? '+' : ''} access key{data.keyCount === 1 ? '' : 's'}
			</p>
		</li>
	</ul>

	<div class="two">
		<section class="card pad" aria-labelledby="connect-h">
			<h2 id="connect-h">Connect a tool</h2>
			<p class="muted">
				Use these with rclone, the AWS CLI, restic or any S3 SDK, plus an access key.
			</p>
			<CopyField id="endpoint" label="S3 endpoint" value={data.account.s3_endpoint} />
			<CopyField id="region" label="Region" value={REGION} />
			<p><a href={resolve('/(app)/keys/new')}>Create an access key</a></p>
		</section>
		{#if !f.events}
			<section class="card pad" aria-labelledby="largest-h">
				<h2 id="largest-h">Largest buckets</h2>
				{#if data.largest.length}
					<ul class="events">
						{#each data.largest as b (b.name)}
							<li>
								<a href={bucketHref(b.name)}>{b.name}</a><span class="muted">
									{bytes(b.stored_bytes)}
								</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="muted">No buckets yet.</p>
				{/if}
			</section>
		{:else}
			<section class="card pad" aria-labelledby="recent-h">
				<h2 id="recent-h">Recent activity</h2>
				{#if data.recent === null}
					<p class="muted">This workspace has too much activity to list the latest here.</p>
				{:else if data.recent.length}
					<ul class="events">
						{#each data.recent as e (e.id)}
							<li>
								<span>{describeEvent(e)}</span><time class="muted" datetime={e.created_at}>
									{ago(e.created_at)}
								</time>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="muted">Nothing has happened in this workspace yet.</p>
				{/if}
			</section>
		{/if}
	</div>
{/if}

<style>
	.events {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-2);
		font-size: var(--font-size-sm);
	}
	.events li {
		display: flex;
		justify-content: space-between;
		gap: var(--space-4);
		border-bottom: 1px solid var(--color-line);
		padding-bottom: var(--space-2);
	}
	.events li > :first-child {
		min-width: 0;
	}
	.events li:last-child {
		border-bottom: 0;
	}
	.events .muted {
		white-space: nowrap;
		flex: none;
	}
</style>
