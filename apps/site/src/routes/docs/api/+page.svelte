<script lang="ts">
	import ProsePage from '#lib/components/ProsePage.svelte';
	import { API_DOCS, API_DOCS_BLOCKS } from '#lib/pages/api.js';
</script>

<ProsePage heading={API_DOCS.heading} lead={API_DOCS.lead} blocks={API_DOCS_BLOCKS} toc />
