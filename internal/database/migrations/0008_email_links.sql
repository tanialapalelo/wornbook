-- Links sent by email to choose a password: for a new account or a forgotten
-- one. Only a hash is kept, so reading this table lets nobody in.
CREATE TABLE email_links (
    token_hash bytea PRIMARY KEY,
    email      text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX email_links_email ON email_links (email);

-- The mailbox behind an email: me+1@gmail.com and m.e@gmail.com are me@gmail.com.
-- With open sign-up each has one account. NULL for accounts made with a code.
ALTER TABLE users ADD COLUMN mailbox text UNIQUE;
