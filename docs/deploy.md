# Deploying Wornbook

One container plus Postgres, behind a reverse proxy that terminates HTTPS.
HTTPS is required: the session cookie is `Secure`, so signing in over plain
HTTP works on `localhost` only.

## Settings

| Name | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres address. The production compose file builds it from `DB_PASSWORD`. |
| `SIGNUP_CODE` | for new accounts | At least 12 characters. Everyone who signs up needs it. Empty closes sign-up; existing accounts keep working. |
| `SIGNUP_OPEN` | no | `true` lets anyone with an email make an account, see below. Not together with `SIGNUP_CODE`. |
| `BREVO_API_KEY`, `MAIL_FROM`, `PUBLIC_URL` | for open sign-up | Emails with a link to choose a password, through [Brevo](https://www.brevo.com). `MAIL_FROM` is a sender verified there, `PUBLIC_URL` the address of the app. They also turn on "Forgot your password?". |
| `CONTACT_EMAIL` | for open sign-up | Shown on the privacy page, to everybody. |
| `MAIL_DAILY_TOTAL`, `MAX_ACCOUNTS` | no | Default 100 emails a day and 200 accounts. |
| `STORAGE_PER_ACCOUNT_MB`, `STORAGE_TOTAL_MB` | no | Room for pictures. Default 200 and 5000; with open sign-up an account has a quarter in its first week. Keep the total well below the free disk: backups need room too. |
| `TRUSTED_EMAILS` | with an AI key | Your own email and those of people you trust, separated by commas; `*` is everyone. Only they may use the paid AI features, and they can still add photos when `STORAGE_TOTAL_MB` is used up by others. |
| `TRUST_PROXY` | behind a proxy | `true` reads the visitor's address from the proxy's `X-Forwarded-For`, for rate limits. Only set it when the app cannot be reached around the proxy. |
| `ANTHROPIC_API_KEY` | no | Turns on automatic names and details for new clothes. |
| `TAG_MODEL`, `TAG_DAILY_LIMIT` | no | Default `claude-sonnet-5-6`, 100 a day per account. |
| `TAG_DAILY_TOTAL`, `TRYON_DAILY_TOTAL` | no | The same for all accounts together. Default 300 and 30. |
| `GEMINI_API_KEY` | no | Turns on "Coba di saya". Use a paid project: the free tier may use pictures to improve Google's products. |
| `TRYON_MODEL`, `TRYON_DAILY_LIMIT` | no | Default `gemini-nano-banana-3`, 10 a day per account. |
| `UMAMI_WEBSITE_ID` | no | Counts visits in your own Umami, see below. |
| `PORT` | no | Default 8080. |

Without the two API keys everything else works; the features stay hidden.
Set a monthly spending limit at both providers as well.

The weather needs no key, only outbound HTTPS from the container to
`api.open-meteo.com` and `geocoding-api.open-meteo.com`. If that is blocked, the
forecast stays away and the rest works.

## First time

1. Copy the repository to the server.
2. Next to `docker-compose.prod.yml`, create a file named `.env` that only you
   can read (`chmod 600`), with `DB_PASSWORD` (letters and digits, for example
   from `openssl rand -hex 24`), `SIGNUP_CODE`, and the API keys you want.
3. Start it:

   ```sh
   docker compose -f docker-compose.prod.yml up -d --build --wait
   ```

4. Point the reverse proxy at `127.0.0.1:8092`. With Caddy, for example:

   ```
   wornbook.example.com {
       reverse_proxy 127.0.0.1:8092
   }
   ```

   With nginx, these lines are needed too. The first one matters for security:
   without it anyone can invent an address and get around the login limits.

   ```
   proxy_set_header X-Forwarded-For $remote_addr;
   client_max_body_size 11m;
   proxy_read_timeout 180s;
   ```

   Behind a CDN such as Cloudflare, `$remote_addr` is the CDN, and all visitors
   would share one login limit. Tell nginx whom to believe, with one
   `set_real_ip_from` for each range on <https://www.cloudflare.com/ips/>:

   ```
   set_real_ip_from 173.245.48.0/20;
   # ... every other range ...
   real_ip_header CF-Connecting-IP;
   ```

   Then `$remote_addr` is the visitor. Do not pass `CF-Connecting-IP` on
   yourself: whoever reaches the server directly can invent it.
5. Open the site, make your account, then empty `SIGNUP_CODE` and run the
   command from step 3 again if nobody else should join.

## Open to everyone

With `SIGNUP_OPEN=true` strangers can store photos on your server. Before that:

1. Set the settings above. The server does not start when one is missing.
2. Read the privacy page in the app (`/privacy`). It describes what the app
   does; what you do with backups and logs is yours to add. It is not legal
   advice.
3. Make sure the backup works, and that old backups are deleted after a while:
   the privacy page promises that.
4. Behind Cloudflare, turn on Bot Fight Mode, or add a rate limit for
   `/api/auth/`.

Someone signs up with their email only. The link in the email leads to the page
where they choose a password, so nobody can make an account with an address that
is not theirs. Each mailbox has one account: `me+1@` is the same as `me@`.
Before an email is sent, the browser solves a small puzzle, which
costs a bot time and needs no captcha.

To close sign-up again, set `SIGNUP_OPEN=false` and restart. To remove an account
somebody else misuses:

```sh
docker compose -f docker-compose.prod.yml exec db psql -U wornbook -d wornbook -c "DELETE FROM users WHERE email = 'name@example.com'"
```

## Counting visits

Optional, with a [Umami](https://umami.is) of your own. The page sends its
counts to `/count` on its own address, and the reverse proxy passes them on, so
the Content-Security-Policy stays closed and no script of Umami is loaded.

1. Add a website in Umami and put its id in `UMAMI_WEBSITE_ID`.
2. In nginx, outside `server`:

   ```
   limit_req_zone $binary_remote_addr zone=wornbook_count:1m rate=60r/m;
   ```

   and inside it, with the local port of Umami:

   ```
   location = /count {
       limit_except POST { deny all; }
       client_max_body_size 2k;
       limit_req zone=wornbook_count burst=20 nodelay;
       limit_req_status 429;
       proxy_pass http://127.0.0.1:<umami-port>/api/send;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header X-Forwarded-For $remote_addr;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header CF-Connecting-IP $remote_addr;
       proxy_set_header Cookie "";
   }
   ```

Everything that can be counted is written out in `web/src/count.ts`.

## Updating and rolling back

Pull the new version and run the command from step 3. Database changes apply
themselves at start. To go back, check out the previous version and run it
again.

## A forgotten password

With `BREVO_API_KEY` set, people do this themselves with "Forgot your
password?". Without it, someone with access to the server can make a new one:

```sh
docker compose -f docker-compose.prod.yml exec app /server -reset-password you@example.com
```

It prints a random password and ends every login of that account. Log in with
it and choose your own in the menu.

## Backup

Everything, pictures included, is in Postgres:

```sh
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U wornbook -Fc wornbook > wornbook.dump
```

The file contains private photos: keep it somewhere only you can read.
