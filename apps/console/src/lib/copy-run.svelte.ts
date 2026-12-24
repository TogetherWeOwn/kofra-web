import { page } from '$app/state';
import { copy, type Copy, type Transfer } from '#lib/transfer.js';

/** One copy or move as a page shows it. Trying again goes on with the parts already stored. */
export class CopyRun {
	sent = $state(0);
	busy = $state(false);
	failure = $state<string | null>(null);
	done = $state<{ bucket: string; key: string; moved: boolean } | null>(null);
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
		this.busy = true;
		this.failure = this.done = null;
		try {
			const answer = await this.#transfer.run((n) => (this.sent = n));
			this.#transfer = null;
			this.done = { bucket: request.toBucket, key: request.toKey, moved: answer.moved === true };
		} catch (err) {
			if (this.left) return;
			this.failure = err instanceof Error ? err.message : 'It did not work.';
		}
		this.busy = false;
	}

	leave() {
		this.left = true;
		this.#transfer?.discard();
	}
}
