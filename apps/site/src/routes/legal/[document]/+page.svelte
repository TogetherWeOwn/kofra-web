<script lang="ts">
	import ProsePage from '#lib/components/ProsePage.svelte';
	import Seo from '#lib/components/Seo.svelte';

	let { data } = $props();
	const document = $derived(data.page);
</script>

<Seo entry={data.entry} />
<ProsePage heading={document.heading} lead={document.lead} blocks={document.blocks} />
