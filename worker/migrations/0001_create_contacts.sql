CREATE TABLE contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  ip_address TEXT,
  user_agent TEXT,
  reply_token TEXT NOT NULL UNIQUE,
  replied_at TEXT,
  draft_reply TEXT,
  conversation_history TEXT NOT NULL DEFAULT '',
  last_sent_reply TEXT
);

CREATE TABLE contact_submission_claims (
  fingerprint TEXT PRIMARY KEY,
  reply_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX contact_submission_claims_expiry ON contact_submission_claims(expires_at);
