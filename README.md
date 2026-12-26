# Wornbook

A wardrobe in a scrapbook. Photograph your clothes, turn them into stickers, and
put together the outfits for a week on the pages of a planner. The interface is in
English or Indonesian. It was first called Lemari, Indonesian for wardrobe; the
Go module and the local database still use that name.

- **Add clothes**: the background is removed in the browser, on your device. The
  colours are read from the photo and the type follows from the name.
- **The book**: the left page has the outfit of one day, the right page the week
  and everything else that suits. Tap a sticker to change it, lock what you like
  and shuffle the rest. A lock belongs to that one piece. Clothes marked too small stay out of the way, and what you wore
  least this week comes first.
- **Accessories**: up to two bags and four pieces of jewellery, a headscarf, hat
  and belt can go with any outfit.
- **Favourites**: the heart keeps an outfit to wear again on another day.
- **Laundry**: clothes in the wash hang on a line and are not offered until they
  are clean again.
- **Weather** (optional): choose a city and every day up to two weeks ahead shows
  its forecast. The shuffle picks outerwear more often when it is cold or rainy.
- **Occasions**: office, casual and weddings to start with; add your own and tick
  the clothes that suit it.
- **The usual week**: say once what each weekday is for, or that it needs no
  outfit (Plan days). Every date can still be different: the office this Saturday,
  casual the next.
- **The calendar is a diary**: outfits are kept by date, for as long as you like.
  See a whole month, and write a note or stick in a photo for each day.
- **Two themes**: a pink scrapbook or a blue one. Choose in the
  menu or on the login page; each device remembers its own.
- **Try on** (optional): draws the outfit on your own photo with Google
  Gemini. Needs an API key and costs a few cents per picture.
- **Automatic details** (optional): Claude names and sorts new clothes.

- **Accounts**: with a code from you, or open to everyone with a confirmed email.
  Deleting an account deletes everything in it.

## Run it

```sh
docker compose up -d --build --wait
```

Open http://localhost:8092 and make an account with the code
`lemari-di-laptop`. "Women's clothes" or "Men's clothes" fills
the wardrobe with 18 examples.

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
| `web/src/diary.ts`, `laundry.ts`, `weather.ts` | The calendar, the washing line, the forecast |
| `web/src/theme.ts`, top of `style.css` | The themes |
| `web/src/rules.ts` | What goes together, and the shuffle |
| `web/src/cut.worker.ts`, `mask.ts` | Background removal |

[docs/deploy.md](docs/deploy.md) covers settings, deployment and backup.
[SECURITY.md](SECURITY.md) says how to report a problem.
[THIRD_PARTY.md](THIRD_PARTY.md) credits the model and the sample photos.

## Privacy

Original photos of clothes stay on the device; the server gets the cut-out
unless you choose the whole photo. With tagging on, that cut-out also goes to
Anthropic. Your own photo is stored in your account and goes to Google only
when you press the try-on button, with a request not to store it there.
Deleting it deletes every try-on made from it.

Photos and notes in the diary are stored in your account and go nowhere else.
For the weather the server sends the name and rounded position of the city you
chose to Open-Meteo, never your account or your own location.

With open sign-up, your email address goes to Brevo when you ask for a link to
choose a password. The app has a privacy page with all of this.

Whoever runs the server can count visits in their own Umami, without cookies:
which screens and features are used, and how fast they are. Names, photos,
notes, cities and emails are never part of it, and a browser that asks not to
be tracked is not counted. [`web/src/count.ts`](web/src/count.ts) is all of it.
