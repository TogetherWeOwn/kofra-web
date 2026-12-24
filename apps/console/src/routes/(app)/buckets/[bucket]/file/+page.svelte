<script lang="ts">
	import FileDetails from '#lib/components/FileDetails.svelte';

	let { data } = $props();
</script>

<!-- One instance per file, so a copy in progress never carries over to another file. -->
{#key `${data.bucket}/${data.file.key}`}
	<FileDetails {data} />
{/key}
