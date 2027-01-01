<script module lang="ts">
	import { fileHref } from '#lib/links.js';

	export function queuedUpload(id: number, bucket: string, key: string, size: number) {
		return { id, key, size, href: fileHref(bucket, key), sent: 0, state: 'waiting' as const };
	}
</script>

<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { Upload } from '#lib/icons.js';
	import { onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { bytes } from '#lib/format.js';
	import { bucketListingHref } from '#lib/links.js';
	import { uploadKey, validKey } from '#lib/paths.js';
	import type { BucketList } from '#lib/server/bucket-list.js';
	import { TransferError, upload, type Transfer } from '#lib/transfer.js';

	let {
		bucket,
		prefix,
		sample = false,
		canOpen,
		onlist
	}: {
		bucket: string;
		prefix: string;
		sample?: boolean;
		canOpen: boolean;
		onlist: (list: BucketList) => void;
	} = $props();

	interface Item {
		id: number;
		href: string;
		key: string;
		size: number;
		sent: number;
		state: 'waiting' | 'uploading' | 'done' | 'failed';
		message?: string;
		/** Another try cannot work. */
		final?: boolean;
		/** Nobody can say whether this file is stored: see `Transfer`. */
		unsure?: boolean;
	}
	let items = $state<Item[]>([]);
	let dragging = $state(false);
	let announce = $state('');
	let next = 0;
	let input: HTMLInputElement;

	const retryable = $derived(items.filter((i) => i.state === 'failed' && !i.final));
	const active = $derived(items.some((i) => i.state === 'waiting' || i.state === 'uploading'));

	const LIST_WAIT_MS = 10_000;
	const transfers = new Map<number, Transfer>();
	const queue: number[] = [];
	let running = false;
	let stopped = false;
	let check = new AbortController();
	/** The bucket may hold files that the list does not show. */
	let stale = false;
	/** The last try to refresh the list failed, or takes long. */
	let behind = $state(false);
	function leave() {
		stopped = true;
		check.abort();
		queue.length = 0;
		for (const t of transfers.values()) t.discard();
		transfers.clear();
	}
	onDestroy(leave);

	function start(files: { file: File; path: string }[]) {
		for (const { file, path } of files) {
			const id = next++;
			const key = uploadKey(prefix, path);
			items.push(queuedUpload(id, bucket, key, file.size));
			transfers.set(id, upload(bucket, key, file, page.data.csrf as string | undefined));
			queue.push(id);
		}
		void work();
	}

	function retry(ids: number[]) {
		for (const id of ids) {
			const it = items.find((i) => i.id === id)!;
			it.state = 'waiting';
			it.message = undefined;
			it.unsure = false;
			queue.push(id);
		}
		void work();
	}

	async function work() {
		if (running) return;
		running = true;
		check.abort();
		while (queue.length) await send();
		running = false;
		if (!stopped && stale) await refresh();
	}

	/**
	 * Reads the list and nothing else. Loading the page's data again would put an error page here
	 * when it fails, and the uploads, with the files to retry, would go with it.
	 */
	async function refresh() {
		check.abort();
		const { signal } = (check = new AbortController());
		const { href, search } = location;
		const late = setTimeout(() => (behind = true), LIST_WAIT_MS);
		try {
			const res = await fetch(bucketListingHref(bucket, search), { signal, redirect: 'manual' });
			if (!res.ok) throw new Error(`The list answered ${res.status}.`);
			const list = (await res.json()) as BucketList;
			// Another folder or bucket may be open by now.
			if (signal.aborted || location.href !== href) return;
			onlist(list);
			stale = behind = false;
		} catch {
			if (!signal.aborted) behind = true;
		} finally {
			clearTimeout(late);
		}
	}

	async function send() {
		let ok = 0;
		let failed = 0;
		let unsure = 0;
		announce = 'Uploading.';
		while (queue.length) {
			const id = queue.shift()!;
			// The proxied copy in `items`, so progress updates are reactive.
			const it = items.find((i) => i.id === id)!;
			if (!validKey(it.key)) {
				it.state = 'failed';
				it.message = 'That file name or path is not allowed.';
				it.final = true;
				failed++;
				continue;
			}
			it.state = 'uploading';
			const transfer = transfers.get(id)!;
			try {
				await transfer.run((n) => (it.sent = n));
				transfers.delete(id);
				stale = true;
				it.state = 'done';
				it.sent = it.size;
				ok++;
			} catch (err) {
				if (stopped) return;
				it.state = 'failed';
				it.message = err instanceof Error ? err.message : 'The upload failed.';
				if (transfer.unsure) {
					stale = true;
					it.unsure = true;
					unsure++;
				} else {
					failed++;
					if (err instanceof TransferError && err.code === 'taken') {
						it.message += ' Give your file a different name, then upload it again.';
						it.final = true;
					}
				}
			}
		}
		announce = `${ok} uploaded${unsure ? `, ${unsure} not confirmed` : ''}${failed ? `, ${failed} failed` : ''}.`;
	}

	function picked(e: Event) {
		const list = (e.currentTarget as HTMLInputElement).files;
		if (list?.length)
			start([...list].map((file) => ({ file, path: file.webkitRelativePath || file.name })));
		input.value = '';
	}

	async function dropped(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		const files = [...(e.dataTransfer?.files ?? [])];
		if (files.length) start(files.map((file) => ({ file, path: file.name })));
	}
</script>

<svelte:window
	onbeforeunload={(e) => {
		if (active) e.preventDefault();
	}}
	onpagehide={leave}
	onpageshow={(e) => {
		if (e.persisted && stopped) location.reload();
	}}
/>

<section class="card pad up" aria-labelledby="up-h">
	<h2 id="up-h">Upload files</h2>
	<div
		class="drop"
		class:dragging
		role="group"
		aria-label="Upload area"
		ondragover={(e) => {
			e.preventDefault();
			dragging = true;
		}}
		ondragleave={() => (dragging = false)}
		ondrop={dropped}
	>
		<Icon icon={Upload} class="icon" />
		<p>Drop files here, or</p>
		<label class="btn-plain btn-sm pick">
			Choose files
			<input bind:this={input} class="sr-only" type="file" multiple onchange={picked} />
		</label>
		<p class="muted">
			They go into {prefix ? prefix : 'the top level of the bucket'}.
			{#if sample}
				The demo accepts files up to 25 MB and keeps only their names and sizes.
			{:else}
				Uploads never replace a file. If a name is taken, choose a different name for yours.
			{/if}
		</p>
	</div>
	<p class="sr-only" role="status">{announce}</p>
	{#if items.length}
		<ul class="list">
			{#each items as it (it.id)}
				<li>
					<span class="name mono">{it.key}</span>
					<progress
						max={it.size || 1}
						value={it.state === 'done' ? it.size || 1 : it.sent}
						aria-label="Progress of {it.key}"
					></progress>
					<span class="st" class:bad={it.state === 'failed'}>
						{#if it.state === 'done'}Uploaded, {bytes(it.size)}
						{:else if it.state === 'failed'}
							{it.unsure ? 'Not confirmed' : 'Failed'}: {it.message}
							{#if it.unsure}
								Keep your original file, and check what is stored under this name.
								{#if canOpen}
									<a href={it.href} target="_blank">Open the file in a new tab</a>
								{/if}
							{/if}
							{#if !it.final}
								<button
									class="btn-plain btn-sm"
									type="button"
									aria-label="Retry {it.key}"
									onclick={() => retry([it.id])}
								>
									Retry
								</button>
							{/if}
						{:else if it.state === 'uploading'}{bytes(it.sent)} of {bytes(it.size)}
						{:else}Waiting{/if}
					</span>
				</li>
			{/each}
		</ul>
		{#if retryable.length > 1}
			<button
				class="btn-plain btn-sm all"
				type="button"
				onclick={() => retry(retryable.map((i) => i.id))}
			>
				Retry all {retryable.length} files
			</button>
		{/if}
		{#if !active && behind}
			<p class="muted">
				The file list below could not be refreshed yet, so new files may be missing from it.
				<button class="btn-plain btn-sm" type="button" onclick={refresh}>Refresh the list</button>
			</p>
		{/if}
	{/if}
	<noscript>
		<p>Uploading from the browser needs JavaScript. Any S3 tool works without it.</p>
	</noscript>
</section>

<style>
	.drop {
		border: 1px dashed var(--color-border-strong);
		border-radius: var(--radius-md);
		padding: var(--space-5);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		background: var(--color-band);
	}
	.drop.dragging {
		border-color: var(--color-accent);
		background: var(--color-accent-soft);
	}
	.drop .muted {
		flex-basis: 100%;
		font-size: var(--font-size-sm);
	}
	.pick:focus-within {
		outline: 2px solid var(--color-focus);
		outline-offset: 2px;
	}
	.list {
		display: grid;
		gap: var(--space-2);
		font-size: var(--font-size-sm);
	}
	.list li {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(80px, 1fr) minmax(0, 2fr);
		gap: var(--space-3);
		align-items: center;
	}
	.name {
		overflow-wrap: anywhere;
	}
	progress {
		width: 100%;
		accent-color: var(--color-accent);
	}
	.st.bad {
		color: var(--color-danger);
	}
	.all {
		justify-self: start;
	}
	@media (max-width: 640px) {
		.list li {
			grid-template-columns: minmax(0, 1fr);
			gap: var(--space-1);
		}
	}
</style>
