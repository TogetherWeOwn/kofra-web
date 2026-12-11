// Plain JavaScript, no imports: scripts/postbuild.mjs copies this file next to the Worker
// entry, and wrangler uploads the adapter output without bundling it (no_bundle).

export const PENDING_RETENTION_S = 7 * 24 * 60 * 60;
export const SUPPRESSION_S = 30 * 24 * 60 * 60;
export const TOKEN_TTL_S = 24 * 60 * 60;

/**
 * @typedef {{ prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<unknown> } } }} PurgeDb
 */

/**
 * @param {PurgeDb} db
 * @param {number} now
 */
export async function purgeExpired(db, now) {
	await db
		.prepare(
			`UPDATE waitlist SET status = 'suppressed', email_enc = NULL
			 WHERE status = 'pending' AND created_at < ?`
		)
		.bind(now - PENDING_RETENTION_S)
		.run();
	await db
		.prepare("DELETE FROM waitlist WHERE status = 'suppressed' AND created_at < ?")
		.bind(now - PENDING_RETENTION_S - SUPPRESSION_S)
		.run();
	await db
		.prepare('DELETE FROM waitlist_send WHERE sent_at < ? AND email_hash IS NULL')
		.bind(now - TOKEN_TTL_S)
		.run();
}

/**
 * @param {unknown} _controller
 * @param {{ WAITLIST_DB?: PurgeDb }} env
 */
export async function purgeScheduled(_controller, env) {
	if (!env.WAITLIST_DB) return;
	await purgeExpired(env.WAITLIST_DB, Math.floor(Date.now() / 1000));
}
