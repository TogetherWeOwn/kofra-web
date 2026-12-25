<script lang="ts">
	import { Button } from '@kofra/ui';
	import { resolve } from '$app/paths';
	import ActionForm from '#lib/components/account/ActionForm.svelte';
	import Field from '#lib/components/account/Field.svelte';

	let { data, form } = $props();
</script>

<svelte:head>
	<title>Name your workspace: Kofra console</title>
</svelte:head>
<h1>Name your workspace</h1>
<ActionForm csrf={data.csrf} result={form}>
	<input type="hidden" name="key" value={data.key} />
	<Field name="name" label="Workspace name" defaultValue={form?.name ?? data.name} />
	<div class="actions"><Button type="submit">Create workspace</Button></div>
</ActionForm>
<p><a href={resolve('/(auth)/sign-out')}>Sign out</a></p>
