<script lang="ts">
	import { resolve } from '$app/paths';
	import { DESTINATION_BUCKET_PATTERN } from '#lib/calculator.js';
	import ProsePage from '#lib/components/ProsePage.svelte';
	import { PROFILE } from '#lib/content.js';
	import generatorScript from '#lib/migration.js?url';
	import { BUCKET_FORMAT } from '#lib/pages/calculator.js';
	import {
		AWS_LOCAL_COPY_NOTICE,
		AWS_MIGRATION_VERSION_NOTICE,
		KOFRA_CONFIG,
		MIGRATION,
		MIGRATION_BLOCKS,
		MIGRATION_PREVIEW_NOTICE,
		MIGRATION_PROVIDERS,
		migrationPath
	} from '#lib/pages/migrate.js';
</script>

<svelte:head>
	<script type="module" src={generatorScript}></script>
</svelte:head>

<ProsePage heading={MIGRATION.heading} lead={MIGRATION.lead} blocks={MIGRATION_BLOCKS}>
	<section aria-labelledby="command-generator" data-twin-skip>
		<h2 id="command-generator">Generate migration commands</h2>
		<noscript>
			<p>Enable JavaScript to generate commands, or use the examples in your provider guide.</p>
		</noscript>
		<form
			id="migration-generator"
			data-kofra={KOFRA_CONFIG}
			data-transfers={PROFILE.concurrency}
			hidden
		>
			<fieldset disabled aria-labelledby="command-generator">
				<div class="field">
					<label for="migration-provider">Source provider</label>
					<select id="migration-provider" name="provider">
						{#each MIGRATION_PROVIDERS as provider (provider.slug)}
							<option
								value={provider.slug}
								data-guide={migrationPath(provider.slug)}
								data-config={provider.config}
								data-aws-endpoint={provider.awsEndpoint}
							>
								{provider.name}
							</option>
						{/each}
					</select>
				</div>
				<div class="field">
					<label for="migration-from">Source bucket</label>
					<input
						id="migration-from"
						name="source"
						required
						minlength="3"
						maxlength="222"
						pattern={'[A-Za-z0-9][A-Za-z0-9._\\-]{1,220}[A-Za-z0-9]'}
						spellcheck="false"
						autocapitalize="none"
					/>
				</div>
				<div class="field">
					<label for="migration-to">Kofra bucket</label>
					<span id="migration-bucket-hint">{BUCKET_FORMAT}</span>
					<input
						id="migration-to"
						name="destination"
						required
						minlength="3"
						maxlength="63"
						pattern={DESTINATION_BUCKET_PATTERN}
						aria-describedby="migration-bucket-hint"
						spellcheck="false"
						autocapitalize="none"
					/>
				</div>
				<div class="field">
					<label for="migration-prefix">Object prefix (optional)</label>
					<span id="migration-prefix-hint">
						Use a folder path such as reports/2025, or leave it blank to copy the whole bucket. The
						copy keeps the prefix in Kofra.
					</span>
					<input
						id="migration-prefix"
						name="prefix"
						aria-describedby="migration-prefix-hint"
						spellcheck="false"
						autocapitalize="none"
					/>
				</div>
				<button type="submit">Generate commands</button>
			</fieldset>
		</form>

		<p id="migration-feedback" role="status"></p>
		<div id="migration-output" hidden>
			<p>
				Add these remotes to your local rclone config. Replace placeholders locally and follow the <a
					id="migration-guide"
					href={resolve('/docs/migrate/[provider=migrationProvider]', { provider: 'aws-s3' })}
				>
					source setup and verification guide
				</a>.
			</p>
			<h3 id="migration-config-label">rclone.conf</h3>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<pre tabindex="0" role="region" aria-labelledby="migration-config-label"><code
					id="migration-config"></code></pre>
			<button type="button" command="--copy" commandfor="migration-config">Copy config</button>
			<h3 id="migration-preview-label">Preview the copy with rclone</h3>
			<p id="migration-preview-notice">{MIGRATION_PREVIEW_NOTICE}</p>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<pre
				tabindex="0"
				role="region"
				aria-labelledby="migration-preview-label"
				aria-describedby="migration-preview-notice"><code id="migration-preview"></code></pre>
			<button type="button" command="--copy" commandfor="migration-preview">
				Copy preview command
			</button>
			<h3 id="migration-script-label">Copy and check with rclone</h3>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<pre tabindex="0" role="region" aria-labelledby="migration-script-label"><code
					id="migration-script"></code></pre>
			<button type="button" command="--copy" commandfor="migration-script">Copy commands</button>
			<details id="migration-aws-output" hidden>
				<summary>AWS CLI alternative</summary>
				<p>{AWS_MIGRATION_VERSION_NOTICE}</p>
				<p>
					Set up the <code>migration-source</code> profile as described in the source guide and
					create the <a href={resolve('/docs/aws-cli#profile')}>Kofra profile</a>. Replace any
					source endpoint placeholders. Run the commands in a POSIX shell in a directory with room
					for a full local copy. Use rclone if keys would collide or change on your local
					filesystem. Use the rclone check in the source guide to verify the copy before cutover.
				</p>
				<p>{AWS_LOCAL_COPY_NOTICE}</p>
				<h3 id="migration-aws-label">Copy with AWS CLI</h3>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<pre tabindex="0" role="region" aria-labelledby="migration-aws-label"><code
						id="migration-aws-script"></code></pre>
				<button type="button" command="--copy" commandfor="migration-aws-script">
					Copy AWS CLI commands
				</button>
			</details>
		</div>
	</section>
</ProsePage>

<style>
	fieldset {
		display: grid;
		gap: var(--space-4);
		border: 0;
		padding: 0;
		margin: 0;
		min-width: 0;
	}
	.field {
		display: grid;
		gap: var(--space-1);
	}
	label {
		font-weight: var(--font-weight-medium);
	}
	.field span {
		font-size: var(--font-size-sm);
		color: var(--color-muted);
	}
	input,
	select,
	button {
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--color-line);
		border-radius: var(--radius-md);
		background: var(--color-surface);
		color: var(--color-ink);
		font: inherit;
	}
	button {
		justify-self: start;
		font-weight: var(--font-weight-medium);
		cursor: pointer;
	}
	button:hover {
		background: var(--color-band);
	}
	details {
		margin-block-start: var(--space-4);
	}
	pre {
		padding: var(--space-3);
		overflow-x: auto;
		background: var(--color-band);
		border-radius: var(--radius-md);
	}
</style>
