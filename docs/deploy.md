# Deploying Wornbook

One container plus Postgres, behind a reverse proxy that terminates HTTPS.
HTTPS is required: the session cookie is `Secure`, so signing in over plain
HTTP works on `localhost` only.

## Settings

| Name | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | yes | Postgres address. The production compose file builds it from `DB_PASSWORD`. |
| `SIGNUP_CODE` | for new accounts | At least 12 characters. Everyone who signs up needs it. Empty closes sign-up; existing accounts keep working. |
| `TRUST_PROXY` | behind a proxy | `true` reads the visitor's address from the proxy's `X-Forwarded-For`, for rate limits. Only set it when the app cannot be reached around the proxy. |
| `ANTHROPIC_API_KEY` | no | Turns on automatic names and details for new clothes. |
| `TAG_MODEL`, `TAG_DAILY_LIMIT` | no | Default `claude-sonnet-5-6`, 100 a day per account. |
| `TAG_DAILY_TOTAL`, `TRYON_DAILY_TOTAL` | no | The same for all accounts together. Default 300 and 30. |
| `GEMINI_API_KEY` | no | Turns on "Coba di saya". Use a paid project: the free tier may use pictures to improve Google's products. |
| `TRYON_MODEL`, `TRYON_DAILY_LIMIT` | no | Default `gemini-nano-banana-3`, 10 a day per account. |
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

   Behind a second proxy or a CDN, make sure the last `X-Forwarded-For` entry
   is still the visitor's address.
5. Open the site, make your account, then empty `SIGNUP_CODE` and run the
   command from step 3 again if nobody else should join.

## Updating and rolling back

Pull the new version and run the command from step 3. Database changes apply
themselves at start. To go back, check out the previous version and run it
again.

## A forgotten password

There is no email reset. Someone with access to the server can make a new one:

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
