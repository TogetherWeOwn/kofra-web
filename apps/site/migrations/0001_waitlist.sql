-- No plaintext address: email_hash is an HMAC with a Worker secret, email_enc is AES-256-GCM.
CREATE TABLE waitlist (
	email_hash TEXT PRIMARY KEY,
	email_enc TEXT,
	status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'suppressed')),
	-- First request for this address; never moved, so retention cannot be extended.
	created_at INTEGER NOT NULL,
	confirmed_at INTEGER,
	CHECK ((status = 'suppressed') = (email_enc IS NULL))
) STRICT;

CREATE INDEX waitlist_pending_created ON waitlist (created_at) WHERE status = 'pending';
CREATE INDEX waitlist_suppressed_created ON waitlist (created_at) WHERE status = 'suppressed';

-- One row per email attempt. The address and token hashes are only needed while the
-- address is pending. Anonymous timestamps continue to enforce the global cap.
CREATE TABLE waitlist_send (
	id INTEGER PRIMARY KEY,
	email_hash TEXT REFERENCES waitlist (email_hash),
	token_hash TEXT,
	sent_at INTEGER NOT NULL,
	CHECK (token_hash IS NULL OR email_hash IS NOT NULL)
) STRICT;

CREATE UNIQUE INDEX waitlist_send_token ON waitlist_send (token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX waitlist_send_address ON waitlist_send (email_hash, sent_at);
CREATE INDEX waitlist_send_time ON waitlist_send (sent_at);
CREATE INDEX waitlist_send_anonymous ON waitlist_send (sent_at) WHERE email_hash IS NULL;

CREATE TRIGGER waitlist_clear_completed_sends AFTER UPDATE OF status ON waitlist
WHEN NEW.status <> 'pending'
BEGIN
	UPDATE waitlist_send SET email_hash = NULL, token_hash = NULL WHERE email_hash = NEW.email_hash;
END;

CREATE TRIGGER waitlist_clear_deleted_sends BEFORE DELETE ON waitlist
BEGIN
	UPDATE waitlist_send SET email_hash = NULL, token_hash = NULL WHERE email_hash = OLD.email_hash;
END;
