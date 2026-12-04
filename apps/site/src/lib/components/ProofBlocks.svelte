<script lang="ts">
	import { proofRows, proofSystems, type ProofReport } from '#lib/proof.js';

	let { report }: { report: ProofReport } = $props();

	const stamp = $derived(
		`${report.generatedAt.slice(0, 10)} ${report.generatedAt.slice(11, 16)} UTC`
	);
	const blocks = $derived(
		report.systems.map((s) => ({
			...proofSystems.find((p) => p.id === s.id)!,
			rows: proofRows(s)
		}))
	);
</script>

<section class="proof" aria-labelledby="proof-h">
	<h2 id="proof-h">Built on Kofra</h2>
	<p class="muted">
		Measured over the last {report.windowDays}
		{report.windowDays === 1 ? 'day' : 'days'}, computed
		<time datetime={report.generatedAt}>{stamp}</time>.
	</p>

	{#each blocks as block (block.id)}
		<article class="case" aria-labelledby="proof-{block.id}">
			<h3 id="proof-{block.id}">{block.name}</h3>
			<p>{block.summary}</p>
			<dl>
				{#each block.rows as row (row.label)}
					<div>
						<dt>{row.label}</dt>
						<dd>{row.value}</dd>
					</div>
				{/each}
			</dl>
		</article>
	{/each}
</section>

<style>
	.proof {
		margin-top: var(--space-12);
	}
	.case {
		margin-top: var(--space-8);
	}
	dl {
		margin-top: var(--space-4);
		border-top: 1px solid var(--color-line);
	}
	dl div {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-5);
		justify-content: space-between;
		padding-block: var(--space-3);
		border-bottom: 1px solid var(--color-line);
	}
	dd {
		margin: 0;
		font-variant-numeric: tabular-nums;
	}
</style>
