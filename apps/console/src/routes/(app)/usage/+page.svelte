<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { resolve } from '$app/paths';
	import { bucketConnectHref, bucketHref } from '#lib/links.js';
	import { Download } from '#lib/icons.js';
	import DailyChart from '#lib/charts/DailyChart.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import UsageTile from '#lib/components/UsageTile.svelte';
	import { bytes, count, dateTime, percent, shortDay } from '#lib/format.js';
	import { storedDay } from '#lib/usage-days.js';

	let { data } = $props();
	const traffic = $derived(data.ws.features.traffic);
	const u = $derived(data.usage);
	const storageAtLimit = $derived(
		data.ws.kind === 'live' &&
			data.ws.features.billing &&
			u.storage_limit_bytes !== null &&
			u.stored_bytes >= u.storage_limit_bytes
	);
	const dl = $derived(u.downloads);
	const downloadsMeasured = $derived(dl.measured === true);
	const days = $derived(data.days ?? []);
	const stored = $derived(days.map(storedDay));
	const gapNote = $derived(
		stored.some((d) => typeof d.value !== 'number')
			? ' A gap means the amount was not measured or is unknown.'
			: ''
	);
	const downloads = $derived(
		days.map((d) => ({
			day: d.day,
			value: d.downloaded_bytes,
			provisional: d.status !== 'final',
			...(downloadsMeasured ? { current: d.day >= dl.period_start.slice(0, 10) } : {})
		}))
	);
	const requests = $derived(days.reduce((n, d) => n + d.requests_approx, 0));
	const totalStored = $derived(data.buckets.reduce((n, b) => n + b.stored_bytes, 0));
	const sorted = $derived([...data.buckets].sort((a, b) => b.stored_bytes - a.stored_bytes));
	const range = $derived(
		days.length ? `${days.length} days to ${shortDay(days.at(-1)!.day)}` : 'No days yet'
	);
</script>

<svelte:head>
	<title>Usage: Kofra console</title>
	<meta
		name="description"
		content="Daily storage, downloads and per-bucket usage for your Kofra workspace."
	/>
</svelte:head>

<div class="ph">
	<div>
		<h1>Usage</h1>
		<p>Updated {dateTime(u.as_of)}. {data.notice}</p>
	</div>
	{#if data.days}
		<div class="ph-act">
			<a class="btn-plain" href={resolve('/(app)/usage/export.csv')} download>
				<Icon icon={Download} class="icon" />Download CSV
			</a>
		</div>
	{/if}
</div>

{#if data.countsCapped}
	<Notice tone="warning" title="Incomplete figures">
		<p>
			This workspace has more buckets than the console can add up. The stored amounts, file counts
			and shares below leave some buckets out.
		</p>
	</Notice>
{/if}
{#if !data.countsComplete}
	<Notice tone="info" title="Still counting">
		<p>
			Stored amounts are being recounted after an update and may be lower than the real figures for
			a while.
		</p>
	</Notice>
{/if}

{#if storageAtLimit}
	<Notice tone="warning" title="Storage limit reached">
		<p>
			Review your current plan and available storage options in
			<a href={resolve('/(app)/billing')}>Billing</a>.
		</p>
	</Notice>
{/if}

<ul class="tiles">
	<UsageTile
		label="Stored now"
		measured
		used={u.stored_bytes}
		limit={u.storage_limit_bytes}
		meterLabel="Storage used of the plan"
		noLimit={data.ws.kind === 'live' ? 'Storage limit unavailable' : undefined}
	/>
	{#if traffic}
		<UsageTile
			label="Uploads, last 24 hours"
			measured={u.upload_24h.measured}
			used={u.upload_24h.used_bytes}
			limit={u.upload_24h.limit_bytes}
			meterLabel="Uploads used of the 24-hour limit"
			detail="Resets {dateTime(u.upload_24h.resets_at)}"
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
		{#if data.days}
			<li class="tile">
				<p class="tile-l">Requests, last {days.length} days</p>
				<p class="tile-v">{count(requests)}</p>
				<p class="tile-s">Approximate. Requests are not charged.</p>
			</li>
		{/if}
	{:else}
		<li class="tile">
			<p class="tile-l">Files</p>
			<p class="tile-v">{count(u.object_count)}</p>
			<p class="tile-s">
				In {count(data.buckets.length)}{data.countsCapped ? '+' : ''} bucket{data.buckets.length ===
				1
					? ''
					: 's'}
			</p>
		</li>
	{/if}
</ul>

{#if data.days}
	<section class="card pad" aria-label="Stored per day">
		<DailyChart
			id="stored"
			kind="step"
			title="Stored per day"
			description="Highest amount stored each day, {range}. Billing uses the monthly average.{gapNote}"
			valueLabel="Stored"
			days={stored}
			reference={u.storage_limit_bytes === null
				? null
				: { value: u.storage_limit_bytes, label: `Plan limit ${bytes(u.storage_limit_bytes)}` }}
		/>
	</section>

	<section class="card pad" aria-label="Downloads per day">
		<DailyChart
			id="downloads"
			kind="columns"
			title="Downloads per day"
			description="Bytes downloaded each day, {range}."
			valueLabel="Downloaded"
			days={downloads}
			legend={downloadsMeasured ? { current: 'This month', context: 'Earlier' } : null}
		/>
	</section>
{/if}

<section class="card" aria-labelledby="pb-h">
	<div class="card-bar">
		<h2 id="pb-h" class="h3">By bucket</h2>
		<p class="muted">
			{bytes(totalStored)} in {count(data.buckets.length)}{data.countsCapped ? '+' : ''} bucket{data
				.buckets.length === 1
				? ''
				: 's'}
		</p>
	</div>
	<div class="table-wrap">
		<table class="tbl">
			<thead>
				<tr>
					<th scope="col">Bucket</th>
					<th scope="col" class="num">Stored</th>
					<th scope="col" class="hs">Share</th>
					<th scope="col" class="num hs">Files</th>
				</tr>
			</thead>
			<tbody>
				{#each sorted as b (b.bucket)}
					<tr>
						<th scope="row" class="wrap-cell">
							{#if !data.open || data.open.includes(b.bucket)}
								<a class="cell-link" href={bucketHref(b.bucket)}>{b.bucket}</a>
							{:else}
								<a class="cell-link" href={bucketConnectHref(b.bucket)}>{b.bucket}</a>
							{/if}
						</th>
						<td class="num">{bytes(b.stored_bytes)}</td>
						<td class="hs">
							<span class="share">
								<svg width="120" height="8" aria-hidden="true">
									<rect class="share-track" width="120" height="8" rx="4" /><rect
										class="share-fill"
										width={Math.max(
											b.stored_bytes > 0 ? 2 : 0,
											(totalStored > 0 ? b.stored_bytes / totalStored : 0) * 120
										)}
										height="8"
										rx="4"
									/>
								</svg>
								<span>{percent(b.stored_bytes, totalStored)}</span>
							</span>
						</td>
						<td class="num hs">{count(b.object_count)}</td>
					</tr>
				{:else}
					<tr><td colspan="4" class="muted">No buckets yet.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	.share {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
	}
	.share-track {
		fill: var(--color-accent-soft);
	}
	.share-fill {
		fill: var(--color-accent);
	}
</style>
