<script lang="ts">
	let { billing = false }: { billing?: boolean } = $props();
</script>

<a href={billing ? 'https://kofra.app/legal/terms#billing' : 'https://kofra.app/legal/terms'}>
	{billing ? 'Terms of Service and Billing Terms' : 'Terms of Service'}
</a>,
<a href="https://kofra.app/legal/privacy">Privacy Policy</a>
and
<a href="https://kofra.app/legal/dpa">Data Processing Agreement</a>
