# Security

Wornbook keeps photos of people and their clothes, so reports are welcome.

**Please report privately**: open the repository's *Security* tab and choose
*Report a vulnerability*. Do not open a public issue, and do not include other
people's data.

Useful in a report: what somebody could do with it, the steps, and the commit
you looked at. One person maintains this project; expect a first answer within a
week. Only the newest version on `main` gets fixes.

Please test on your own copy (`docker compose up -d --build --wait`), never
against somebody else's site or accounts.

## How it is protected

- Passwords are hashed with Argon2id; login tokens and emailed links are stored
  as hashes only.
- With open sign-up, an account exists only after its email address is confirmed,
  each mailbox has one, and the page never tells whether an email has an account.
- Every picture is decoded and encoded again on the server, which drops
  locations and hidden content.
- Every query is bound to the account that asks.
- There are limits on logins, emails, accounts, storage and paid AI calls.
- Each change runs tests, a linter, `govulncheck`, `pnpm audit` and a secret
  scan over the whole history.

Known and accepted: somebody with many internet addresses can use up the login attempts
of one email for ten minutes, or the emails of one day.
