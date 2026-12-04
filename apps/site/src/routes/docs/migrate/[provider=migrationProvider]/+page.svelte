<script lang="ts">
	import ProsePage from '#lib/components/ProsePage.svelte';

	let { data } = $props();
</script>

<ProsePage heading={data.heading} lead={data.lead} blocks={data.blocks} toc />
