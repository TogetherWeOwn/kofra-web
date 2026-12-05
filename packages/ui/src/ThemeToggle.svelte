<script lang="ts">
	let { label = 'Dark theme' }: { label?: string } = $props();
</script>

<!--
	A toggle button: the name stays "Dark theme" and aria-pressed carries the state.
	theme.js sets aria-pressed and handles clicks. Hidden until theme.js has run
	(html.js), because without script the button could not work.
-->
<button type="button" class="tt" data-theme-toggle aria-pressed="false" title={label}>
	<!-- Lucide's moon and sun (ISC licence) drawn inline: the console loads this toggle on every
		page, and Lucide's icon components would add their renderer to its bundle. -->
	<svg
		class="moon"
		xmlns="http://www.w3.org/2000/svg"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="1.75"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<path
			d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
		/>
	</svg>
	<svg
		class="sun"
		xmlns="http://www.w3.org/2000/svg"
		width="18"
		height="18"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="1.75"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<circle cx="12" cy="12" r="4" />
		<path d="M12 2v2" />
		<path d="M12 20v2" />
		<path d="m4.93 4.93 1.41 1.41" />
		<path d="m17.66 17.66 1.41 1.41" />
		<path d="M2 12h2" />
		<path d="M20 12h2" />
		<path d="m6.34 17.66-1.41 1.41" />
		<path d="m19.07 4.93-1.41 1.41" />
	</svg>
	<span class="sr">{label}</span>
</button>

<style>
	.tt {
		display: none;
		align-items: center;
		justify-content: center;
		width: var(--size-control-md);
		height: var(--size-control-md);
		padding: 0;
		background: transparent;
		color: var(--color-ink-2);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	:global(html.js) .tt {
		display: inline-flex;
	}
	.tt:hover {
		color: var(--color-ink);
		border-color: var(--color-ink);
	}
	.tt :global(.sun),
	.tt:global([aria-pressed='true']) :global(.moon) {
		display: none;
	}
	.tt:global([aria-pressed='true']) :global(.sun) {
		display: block;
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
		border: 0;
	}
</style>
