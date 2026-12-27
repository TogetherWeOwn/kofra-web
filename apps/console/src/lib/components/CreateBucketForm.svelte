<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import Csrf from '#lib/components/account/Csrf.svelte';
	import { focusFirstInvalid } from '#lib/forms.js';
	import { CircleAlert } from '#lib/icons.js';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { Button } from '@kofra/ui';
	import ProblemNotice from './ProblemNotice.svelte';
	import CopyField from './CopyField.svelte';
	import type { ShownProblem } from '#lib/types.js';

	let {
		form,
		firstBucket = false
	}: { form: { name?: string; problem?: ShownProblem } | null; firstBucket?: boolean } = $props();
	const fieldProblem = $derived(
		Boolean(
			form?.problem &&
			['invalid_bucket_name', 'bucket_already_exists', 'validation_failed'].includes(
				form.problem.code ?? ''
			)
		)
	);
	let busy = $state(false);
</script>

<section class="card pad" aria-labelledby="create-h">
	<h2 id="create-h">{firstBucket ? 'Create your first bucket' : 'Create bucket'}</h2>
	<p class="muted">The name is part of every file's address and cannot be changed later.</p>
	{#if form?.problem && !fieldProblem}<ProblemNotice problem={form.problem} />{/if}
	<form
		class="form"
		method="POST"
		action={firstBucket ? '?/create' : '?/create&create'}
		aria-labelledby="create-h"
		use:enhance={() => {
			busy = true;
			return async ({ update, result }) => {
				await update({ reset: false });
				busy = false;
				if (result.type === 'failure') await focusFirstInvalid();
			};
		}}
	>
		<Csrf />
		<div class="field">
			<label for="name">Bucket name</label>
			<input
				class="input mono"
				id="name"
				name="name"
				required
				minlength="3"
				maxlength="63"
				autocomplete="off"
				autocapitalize="none"
				spellcheck="false"
				defaultValue={form?.name ?? ''}
				aria-describedby="name-help{fieldProblem ? ' name-err' : ''}"
				aria-invalid={fieldProblem ? 'true' : undefined}
			/>
			<p class="help" id="name-help">
				3 to 63 lowercase letters, digits or hyphens, starting and ending with a letter or digit.
				For example <code>family-photos</code>.
			</p>
			{#if fieldProblem && form?.problem}
				<p class="err" id="name-err">
					<Icon icon={CircleAlert} class="icon" />{form.problem.message}
				</p>
				<CopyField value={form.problem.requestId} />
			{/if}
		</div>
		<div class="actions">
			<Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create bucket'}</Button>
			{#if !firstBucket}<a href={resolve('/(app)/buckets')}>Cancel</a>{/if}
		</div>
	</form>
</section>
