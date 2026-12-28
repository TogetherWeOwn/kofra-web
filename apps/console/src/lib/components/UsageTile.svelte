<script lang="ts">
	import Meter from './Meter.svelte';
	import { bytes, percent } from '#lib/format.js';

	let {
		label,
		measured,
		used,
		limit,
		meterLabel,
		detail,
		noLimit = 'No limit applies'
	}: {
		label: string;
		measured: boolean | undefined;
		used: number;
		limit: number | null;
		meterLabel: string;
		detail?: string;
		noLimit?: string;
	} = $props();

	const sub = $derived(
		limit === null ? noLimit : (detail ?? `${percent(used, limit)} of ${bytes(limit)}`)
	);
	const amounts = $derived(
		limit === null ? '' : `${bytes(used)} used, ${percent(used, limit)} of ${bytes(limit)}`
	);
	const valueText = $derived(detail ? `${amounts}. ${detail}` : amounts);
</script>

<li class="tile">
	<p class="tile-l">{label}</p>
	{#if measured}
		<p class="tile-v">{bytes(used)}</p>
		{#if limit !== null}<Meter value={used} max={limit} label={meterLabel} text={valueText} />{/if}
		<p class="tile-s">{sub}</p>
	{:else}
		<p class="tile-v">{measured === false ? 'Not measured' : 'Unknown'}</p>
	{/if}
</li>
