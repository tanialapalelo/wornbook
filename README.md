# Lemari

A wardrobe you can play with. Photograph your clothes, see them hang in a 3D
fitting room, and put together five outfits for the week. The interface is in
Indonesian.

- **Add clothes**: the background is removed in the browser, on your device.
- **Fitting room**: what hangs in the middle is worn. Pull a rail or tap a piece
  to change it, lock what you like and shuffle the rest. A lock belongs to that
  one piece. Clothes marked too small stay out of the way, and what you wore
  least this week comes first.
- **Occasions**: office, casual and weddings to start with; add your own and tick
  the clothes that suit it.
- **History**: outfits are kept by date, for as long as you like. Page through the
  weeks, or see a whole month under Riwayat.
- **Coba di saya** (optional): draws the outfit on your own photo with Google
  Gemini. Needs an API key and costs a few cents per picture.
- **Automatic details** (optional): Claude names and sorts new clothes.

## Run it

```sh
docker compose up -d --build --wait
```

Open http://localhost:8092 and make an account with the code
`lemari-di-laptop`. "Pakai 18 baju contoh" fills the wardrobe with samples.

To try the optional features, set `ANTHROPIC_API_KEY` or `GEMINI_API_KEY` in
the shell before that command.

## Work on it

```sh
docker compose up -d --wait          # server and database
cd web && pnpm install && pnpm dev   # http://localhost:5199, live reload
pnpm typecheck && pnpm test
go vet ./... && golangci-lint run && go test -race ./...
```

Turn on the commit check once: `git config core.hooksPath .githooks`.

| Where | What |
|---|---|
| `cmd/server`, `internal/` | Go server: accounts, clothes, week plan, AI calls |
| `internal/database/migrations` | The tables |
| `web/src/scene.ts` | The 3D wall with its rails |
| `web/src/rules.ts` | What goes together, and the shuffle |
| `web/src/cut.worker.ts`, `mask.ts` | Background removal |

[docs/deploy.md](docs/deploy.md) covers settings, deployment and backup.
[THIRD_PARTY.md](THIRD_PARTY.md) credits the model and the sample photos.

## Privacy

Original photos of clothes stay on the device; the server gets the cut-out
unless you choose the whole photo. With tagging on, that cut-out also goes to
Anthropic. Your own photo is stored in your account and goes to Google only
when you press the try-on button, with a request not to store it there.
Deleting it deletes every try-on made from it.
