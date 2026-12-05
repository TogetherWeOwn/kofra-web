<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { Copy } from '#lib/icons.js';

	let { value, label }: { value: string; label: string } = $props();
	let feedback = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		try {
			await navigator.clipboard.writeText(value);
			feedback = 'Copied';
		} catch {
			feedback = 'Copy failed. Select the text and copy it.';
		}
		clearTimeout(timer);
		timer = setTimeout(() => (feedback = ''), 2500);
	}
</script>

<!-- Needs script (the clipboard API); hidden until the theme script marks html.js. -->
<button type="button" class="copy btn-plain btn-sm" onclick={copy} aria-label={label}>
	<Icon icon={Copy} class="icon" />Copy
</button>
<span class="muted" role="status">{feedback}</span>

<style>
	.copy {
		display: none;
	}
	:global(html.js) .copy {
		display: inline-flex;
	}
</style>
