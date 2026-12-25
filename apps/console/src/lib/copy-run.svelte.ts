import { page } from '$app/state';
import { copy, type Copy, type Transfer } from '#lib/transfer.js';

/** One copy or move as a page shows it. Trying again goes on with the parts already stored. */
export class CopyRun {
	sent = $state(0);
	busy = $state(false);
	failure = $state<string | null>(null);
	/** The step that ends the copy or move may have worked: its answer was lost. */
	unsure = $state(false);
	done = $state<{ bucket: string; key: string; move: unknown } | null>(null);
	/** The page was left, which stopped the transfer. */
	left = false;
	#transfer: Transfer | null = null;
	/** What `#transfer` was made for: another try goes on with it only if nothing was edited. */
	#made = '';

	async run(request: Copy) {
		if (this.busy) return;
		const id = JSON.stringify(request);
		if (!this.#transfer || this.#made !== id) {
			this.#transfer?.discard();
			this.#transfer = copy(request, page.data.csrf as string | undefined);
			this.#made = id;
			this.sent = 0;
		}
		const transfer = this.#transfer;
		this.busy = true;
		this.failure = this.done = null;
		try {
			const answer = await transfer.run((n) => (this.sent = n));
			this.#transfer = null;
			this.done = { bucket: request.toBucket, key: request.toKey, move: answer.move };
		} catch (err) {
			if (this.left) return;
			this.unsure = transfer.unsure;
			this.failure = err instanceof Error ? err.message : 'It did not work.';
		}
		this.busy = false;
	}

	leave() {
		this.left = true;
		this.#transfer?.discard();
	}
}
