<script lang="ts">
	import type { Snippet } from 'svelte';

	let { icon, class: className }: { icon: Snippet; class?: string } = $props();
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	width="24"
	height="24"
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	class={className}
	aria-hidden="true"
>
	{@render icon()}
</svg>
