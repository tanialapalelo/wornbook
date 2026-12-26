# Lemari

A wardrobe in a scrapbook. Photograph your clothes, turn them into stickers, and
put together the outfits for a week on the pages of a planner. The interface is in
English or Indonesian.

- **Add clothes**: the background is removed in the browser, on your device. The
  colours are read from the photo and the type follows from the name.
- **The book**: the left page has the outfit of one day, the right page the week
  and everything else that suits. Tap a sticker to change it, lock what you like
  and shuffle the rest. A lock belongs to that one piece. Clothes marked too small stay out of the way, and what you wore
  least this week comes first.
- **Accessories**: a bag, headscarf, jewellery, hat and belt can go with any
  outfit, one of each.
- **Occasions**: office, casual and weddings to start with; add your own and tick
  the clothes that suit it.
- **The usual week**: say once what each weekday is for, or that it needs no
  outfit (Atur hari). Every date can still be different: the office this Saturday,
  casual the next.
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
| `web/src/room.ts`, `page.ts` | The book, and the outfit as stickers |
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
