-- Admin accounts: the Cloudflare Access identities (e-mail addresses) that may use /admin.
-- The setup wizard creates the first one. ADMIN_TOKEN keeps working next to them.
CREATE TABLE IF NOT EXISTS admin_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_accounts_email ON admin_accounts(email);
