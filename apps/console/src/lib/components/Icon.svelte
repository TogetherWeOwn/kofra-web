<script lang="ts">
	import type { IconNode } from '#lib/icons.js';

	// Draws a Lucide icon from its data (#lib/icons.ts) with Lucide's default attributes. Every
	// console icon is decorative: it is hidden from assistive technology and the text beside it
	// carries the meaning.
	let { icon, class: className }: { icon: IconNode; class?: string } = $props();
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
	{#each icon as [tag, attrs], i (i)}
		<svelte:element this={tag} {...attrs} />
	{/each}
</svg>
