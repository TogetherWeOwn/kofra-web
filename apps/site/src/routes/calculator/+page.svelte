<script lang="ts">
	import { Button, Callout, CodeBlock } from '@kofra/ui';
	import calculatorScript from '#lib/calculator.js?url';
	import {
		DESTINATION_BUCKET_PATTERN,
		SOURCE_BUCKET_PATTERN,
		formatCost
	} from '#lib/calculator.js';
	import Blocks from '#lib/components/Blocks.svelte';
	import Inline from '#lib/components/Inline.svelte';
	import PageHead from '#lib/components/PageHead.svelte';
	import { PRIMARY_CTA, PROFILE } from '#lib/content.js';
	import {
		BUCKET_FORMAT,
		CALCULATOR,
		DOWNLOAD_RANGE,
		ESTIMATE_NOTES,
		ESTIMATE_ROWS,
		EXAMPLE_BUCKETS,
		INITIAL_ESTIMATE,
		MIGRATION_METHODS,
		MIGRATION_NOTES,
		MIGRATION_SOURCES,
		STORAGE_RANGE,
		USAGE
	} from '#lib/pages/calculator.js';
	import { ESTIMATE_RATES } from '#lib/pricing-config.js';
</script>

<svelte:head>
	<script type="module" src={calculatorScript}></script>
</svelte:head>

<PageHead heading={CALCULATOR.heading} lead={CALCULATOR.lead}>
	{#if CALCULATOR.priceNote}<Callout tone="info"><p>{CALCULATOR.priceNote}</p></Callout>{/if}
</PageHead>

<section class="sec sec-tight" aria-labelledby="usage-heading">
	<div class="wrap">
		<div class="estimate-grid">
			<div class="panel">
				<h2 class="h2-sm" id="usage-heading">{CALCULATOR.usageHeading}</h2>
				<fieldset
					id="calculator-usage"
					aria-labelledby="usage-heading"
					data-rates={JSON.stringify(ESTIMATE_RATES)}
					disabled
				>
					<div class="field">
						<label for="storage-tb">Average storage (TB)</label>
						<input
							id="storage-tb"
							type="number"
							inputmode="decimal"
							min="0"
							max={USAGE.storage.max}
							step={USAGE.storage.step}
							required
							value={USAGE.storage.initial}
							aria-describedby="storage-range"
						/>
						<p class="hint" id="storage-range">
							{STORAGE_RANGE}
						</p>
					</div>
					<div class="field">
						<label for="downloads-gb">Downloads (GB)</label>
						<input
							id="downloads-gb"
							type="number"
							inputmode="numeric"
							min="0"
							max={USAGE.downloads.max}
							step={USAGE.downloads.step}
							required
							value={USAGE.downloads.initial}
							aria-describedby="downloads-range"
						/>
						<p class="hint" id="downloads-range">
							{DOWNLOAD_RANGE}
						</p>
					</div>
				</fieldset>
				<p class="hint status" id="usage-status" role="status"></p>
				<noscript>
					<p class="hint">Enable JavaScript to edit the example usage and bucket names.</p>
				</noscript>
			</div>
			<div class="panel">
				<h2 class="h2-sm" id="results-heading">Estimated monthly bill</h2>
				<p class="kofra-result">
					<label for="kofra-total">{CALCULATOR.kofraPlan}</label>
					<output id="kofra-total" for="storage-tb downloads-gb">
						{formatCost(INITIAL_ESTIMATE.kofra)}
					</output>
				</p>
				<table aria-labelledby="results-heading">
					<thead>
						<tr>
							<th scope="col">Provider</th><th scope="col">Monthly bill</th><th scope="col">
								With Kofra
							</th>
						</tr>
					</thead>
					<tbody>
						{#each ESTIMATE_ROWS as row (row.provider)}
							<tr data-estimate-provider={row.provider} data-unavailable={row.unavailable}>
								<th scope="row">{row.name}</th>
								<td data-cost>{row.cost}</td>
								<td data-savings>{row.savings}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</div>
		<details class="assumptions">
			<summary>How the estimates work</summary>
			<Blocks blocks={ESTIMATE_NOTES} />
		</details>
	</div>
</section>

<section class="sec sec-alt" aria-labelledby="migration">
	<div class="wrap">
		<div class="sec-head">
			<h2 id="migration">{CALCULATOR.migrationHeading}</h2>
			<p>{CALCULATOR.migrationLead}</p>
		</div>

		<fieldset
			id="migration-inputs"
			class="migration-fields"
			aria-labelledby="migration"
			data-sources={JSON.stringify(MIGRATION_SOURCES)}
			data-transfers={PROFILE.concurrency}
			disabled
		>
			<div class="field">
				<label for="source-provider">Source provider</label>
				<select id="source-provider">
					{#each MIGRATION_SOURCES as source (source.id)}
						<option value={source.id}>{source.name}</option>
					{/each}
				</select>
			</div>
			<div class="field">
				<label for="source-bucket">Source bucket</label>
				<input
					id="source-bucket"
					type="text"
					value={EXAMPLE_BUCKETS.source}
					pattern={SOURCE_BUCKET_PATTERN}
					required
					maxlength="63"
					spellcheck="false"
					autocapitalize="off"
					autocomplete="off"
				/>
			</div>
			<div class="field">
				<label for="destination-bucket">Kofra bucket</label>
				<input
					id="destination-bucket"
					type="text"
					value={EXAMPLE_BUCKETS.destination}
					pattern={DESTINATION_BUCKET_PATTERN}
					required
					maxlength="63"
					spellcheck="false"
					autocapitalize="off"
					autocomplete="off"
					aria-describedby="bucket-format"
				/>
				<p class="hint" id="bucket-format">
					{BUCKET_FORMAT}
				</p>
			</div>
		</fieldset>
		<p class="hint status" id="migration-status" role="status"></p>
		<p id="source-setup">{MIGRATION_SOURCES[0].setup}</p>
		<Blocks blocks={MIGRATION_NOTES} />

		<div class="commands" id="migration-commands" hidden={false}>
			{#each MIGRATION_METHODS as method (method.id)}
				<article class="panel" id="command-{method.id}">
					<h3>{method.title}</h3>
					<p><Inline text={method.help} /></p>
					<CodeBlock code={method.code} />
					<div class="copy">
						<button type="button" data-copy="command-{method.id}" hidden>
							Copy {method.id === 'rclone' ? 'rclone' : 'AWS CLI'} commands
						</button>
						<span class="hint" role="status"></span>
					</div>
				</article>
			{/each}
		</div>
		<p class="after"><Button href={PRIMARY_CTA.href}>{PRIMARY_CTA.label}</Button></p>
	</div>
</section>

<style>
	.estimate-grid,
	.commands {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--space-5);
	}
	.estimate-grid {
		grid-template-columns: minmax(0, 4fr) minmax(0, 6fr);
	}
	.panel {
		min-width: 0;
		padding: clamp(var(--space-4), 3vw, var(--space-8));
		border: 1px solid var(--color-line);
		border-radius: var(--radius-md);
		background: var(--color-surface);
	}
	fieldset {
		display: grid;
		gap: var(--space-4);
		min-width: 0;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.migration-fields {
		grid-template-columns: repeat(3, minmax(0, 1fr));
		margin-bottom: var(--space-4);
	}
	.field {
		display: grid;
		align-content: start;
		gap: var(--space-2);
	}
	label {
		font-weight: var(--font-weight-semibold);
	}
	input,
	select,
	button {
		min-height: var(--size-control-lg);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-sm);
		background: var(--color-surface);
		color: var(--color-ink);
		font: inherit;
	}
	input,
	select {
		width: 100%;
	}
	button,
	summary {
		cursor: pointer;
	}
	input:global([aria-invalid='true']) {
		border-color: var(--color-danger);
	}
	.hint {
		margin: 0;
		color: var(--color-ink-2);
		font-size: var(--font-size-sm);
	}
	.status:not(:empty) {
		margin-top: var(--space-3);
	}
	.kofra-result {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-2);
		margin: 0;
		padding: var(--space-3);
		border-radius: var(--radius-sm);
		background: var(--color-band);
	}
	output {
		font-size: var(--font-size-2xl);
		font-weight: var(--font-weight-semibold);
	}
	table {
		margin-top: var(--space-3);
		font-size: var(--font-size-sm);
	}
	th,
	td {
		padding: var(--space-2);
		border-bottom: 1px solid var(--color-line);
	}
	tbody th {
		font-weight: var(--font-weight-medium);
	}
	td,
	output {
		font-variant-numeric: tabular-nums;
	}
	th:not(:first-child),
	td {
		text-align: right;
	}
	.assumptions {
		margin-top: var(--space-5);
		max-width: 76ch;
	}
	summary {
		width: fit-content;
		font-weight: var(--font-weight-semibold);
	}
	.commands {
		margin-top: var(--space-5);
	}
	.commands[hidden] {
		display: none;
	}
	article h3 {
		margin: 0;
		font-size: var(--font-size-lg);
	}
	.copy {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		margin-top: var(--space-3);
	}
	.copy button:hover {
		background: var(--color-band);
	}
	@media (max-width: 760px) {
		.estimate-grid,
		.commands,
		.migration-fields {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
