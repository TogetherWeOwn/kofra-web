# Early-access waitlist

The site can collect email addresses on `/early-access` and confirm them by double opt-in.
**It is off by default** and must stay off until the legal entity and the privacy policy are
approved and in force.

## Limits on confirmation emails

- **All addresses together:** 50 email attempts in any 24 hours by default; set `WAITLIST_DAILY_SEND_CAP`
  (a whole number, 1 to 100000) to change it. The cap protects the shared email quota (see Cost);
  pick it so that 30 days at the cap stay inside what the account can afford. Someone who can pass
  Turnstile repeatedly can use up the cap and block sign-ups for a day; that is the accepted
  trade-off against an unbounded bill.

## What counts as the same address

- **Plus- and dot-variants are different addresses.** `ada+one@example.com`, `a.da@example.com`
  and `ada@example.com` each get their own row. Folding them is only correct for some providers,
  and guessing wrong would merge two people's mailboxes. The cost is that one mailbox can be
  signed up several times; the per-address and daily caps bound the emails this can cause, and
  the invitation job should send one launch email per row regardless.

## Retention

- **Confirmed** rows are kept until the launch invitation has been sent or the person asks to be
  removed, then deleted. After the invitation, delete the table contents.

The privacy policy must state these periods (7 days, then the hash for 30 more), the purpose (one
launch email), and that the form uses Cloudflare Turnstile.

## Where an address can appear outside the database

- **Email provider logs.** The email service's activity log may keep recipient addresses of sent
  emails. This has not been verified. Check the log and its retention before enabling, and cover
  it in the privacy policy.

## Cost

- **Email:** the zone is onboarded to Cloudflare Email Sending. On Workers Paid, 3,000 outbound
  emails a month are included per account, then $0.35 per 1,000. The quota is shared with every
  other sender on the account. Emails to verified destination addresses are free.
- **Turnstile, D1, the hourly cron trigger and the rate-limit binding:** within their free allowances at this volume.

## Enable it

Run the commands in `apps/site`. Never put a secret value on a command line, in a file in the
repository, or in CI logs.

1. **Prerequisites.** The legal entity and the privacy policy are approved and published. The
   policy covers the waitlist, its retention and Cloudflare Turnstile. Verify the address removal
   tool against a test database before collecting personal data.

2. **Database.** Create it, add the binding, apply the migration:

   ```sh
   npx wrangler d1 create kofra-waitlist
   ```

   Add to `wrangler.jsonc`, with the `database_id` the command printed:

   <!-- prettier-ignore -->
   ```jsonc
   "d1_databases": [
     {
       "binding": "WAITLIST_DB",
       "database_name": "kofra-waitlist",
       "database_id": "<id from the command>",
       "migrations_dir": "migrations"
     }
   ]
   ```

   ```sh
   npx wrangler d1 migrations apply kofra-waitlist --remote
   ```

3. **Email binding.** Add to `wrangler.jsonc`:

   ```jsonc
   "send_email": [{ "name": "EMAIL" }]
   ```

4. **Turnstile.** Create a Turnstile widget for the site's hostname in the Cloudflare dashboard.
   The site key is public and goes in `vars`. The secret key is set in step 5. Cloudflare's
   always-pass test keys do not work here, on purpose: the Worker checks the hostname and action.

5. **Secrets.** Generate each key with `openssl rand` and pipe it straight into
   `wrangler secret put`, which reads the value from standard input. Nothing is printed and nothing
   appears in the process list:

   ```sh
   openssl rand -base64 32 | npx wrangler secret put WAITLIST_HMAC_KEY
   openssl rand -base64 32 | npx wrangler secret put WAITLIST_ENC_KEY
   npx wrangler secret put TURNSTILE_SECRET_KEY   # paste the secret key at the hidden prompt
   ```

   The two keys must be two separate `openssl rand` runs. Worker secrets cannot be read back. If
   you need a backup of `WAITLIST_ENC_KEY` (without it the stored addresses cannot be decrypted),
   use this alternative to the encryption-key command above. Create a private temporary file
   outside the checkout and pass it to Wrangler on standard input:

   ```sh
   key_dir=$(mktemp -d /tmp/kofra-waitlist.XXXXXXXX) &&
     (umask 077 && openssl rand -base64 32 > "$key_dir/waitlist-enc.key") &&
     npx wrangler secret put WAITLIST_ENC_KEY < "$key_dir/waitlist-enc.key"
   ```

   Save the key in a password manager or other secret store, then delete the temporary file and
   directory with `rm -- "$key_dir/waitlist-enc.key"` and `rmdir -- "$key_dir"`.

6. **Switch it on.** In `wrangler.jsonc` `vars`:

   ```jsonc
   "WAITLIST_ENABLED": "true",
   "WAITLIST_FROM": "<sender address on the onboarded domain>",
   "TURNSTILE_SITE_KEY": "<site key>"
   ```

   Optionally set `"WAITLIST_DAILY_SEND_CAP"` (see Limits). Put the flag and site key in the
   Wrangler config before building so the form and Worker use the same settings. Release through
   the protected workflow.

7. **Check.**
   - The build log ends with `waitlist=true`.
   - `/early-access` shows the form, and its `Content-Security-Policy` header lists
     `https://challenges.cloudflare.com` in `script-src` and `frame-src`. On a PR preview, verify
     that the actual Turnstile widget loads and completes the challenge without CSP errors.
   - Sign up with your own address, confirm from the email, and see "You are on the list".
   - The Worker's settings show the hourly cron trigger.

If any binding or secret is missing or malformed, the endpoints keep answering 404 (fail closed)
even with the flag on. A form that renders but always leads to a 404 means step 2, 3 or 5 is
incomplete.

## Switch it off

Set `WAITLIST_ENABLED` to `"false"`, build and deploy. Confirmed rows stay until deleted;
unconfirmed ones keep expiring on schedule as long as the database binding stays in place.

## Local browser smoke test

In a local-only build config, set `WAITLIST_ENABLED` to `"true"` and
`TURNSTILE_SITE_KEY` to a nonempty placeholder. From `apps/site`, run
`KOFRA_E2E_WAITLIST=1 pnpm run test:e2e waitlist.test.ts`. The test stubs the widget and
the form POST inside the browser. It checks the served CSP and form behavior without external
calls, secrets or a real database. Revert the local config changes when finished.

## Not built yet

- The launch invitation job (decrypts confirmed addresses with `decryptEmail`, sends, deletes).
  Render product news and launch invitations with the marketing footer in `waitlist.ts`.
- A removal tool for "delete my address" requests. Removal means computing the address's
  `email_hash` with `WAITLIST_HMAC_KEY` and deleting that row; it needs the key, so it must run as
  Worker code, not as a shell one-liner with the key on the command line.
- Key rotation. Changing `WAITLIST_HMAC_KEY` orphans existing rows; changing `WAITLIST_ENC_KEY`
  makes them undecryptable. Do not change either while rows exist.
