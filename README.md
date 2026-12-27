# Wornbook

![An outfit for Tuesday on the left page, the week and other clothes on the right](docs/images/day.webp)

I wanted to know what is in my wardrobe, what still fits, and what to wear to the
office or anywhere else. So I made a scrapbook of it: photograph a piece once, and
it becomes a sticker to plan the week with.

It runs in the browser on a phone or a computer, in English or Indonesian, on a
server of your own.

## What it does

### Plan a week

![Seven outfits, clothes not worn this week and notes](docs/images/week.webp)

- Every day gets an outfit: top and bottom or a dress, shoes, a layer over it, up
  to two bags and four pieces of jewellery, a headscarf, hat and belt.
- Tap a sticker to change it. Lock what you like and shuffle the rest.
- Say once what each weekday is for: office, casual, a wedding or an occasion of
  your own. Any date can differ, so this Saturday can be the office and the next
  one casual.
- What you wore least this week is offered first. Clothes that are too small stay
  out of the way.
- Press the heart to keep an outfit for another day.
- Choose a city to see the forecast for each day. The shuffle picks a jacket more
  often when it is cold or rainy.

### Look back

![December with an outfit on most days, one day open with its note](docs/images/calendar.webp)

The calendar keeps what you wore for as long as you like. Each day has room for a
note and a photo.

### Keep track of the laundry

![Clothes pegged to a washing line](docs/images/laundry.webp)

Clothes in the wash hang on a line and are not offered until they are clean.

### Add clothes

Take a photo or choose one. The background is removed on your own device, the
colours are read from the picture and the type follows from the name. Search the
wardrobe by name, colour or occasion, and note whether a piece still fits.

### Pink or blue, large or small

| | |
|---|---|
| ![The week on a phone, pink](docs/images/phone.webp) | ![One outfit on a phone, blue](docs/images/phone-blue.webp) |

![The blue scrapbook on a computer](docs/images/blue.webp)

### With an API key

These two are off until you add a key, and they cost money to use.

- **Try on** draws the outfit on a photo of you, with Google Gemini. A picture
  costs a few cents.
- **Automatic details** names and sorts new clothes, with Claude.

The clothes in these pictures are the examples that come with the app.

## Run it

You need Docker.

```sh
docker compose up -d --build --wait
```

Open http://localhost:8092 and make an account with the code
`lemari-di-laptop`. "Women's clothes" or "Men's clothes" fills
the wardrobe with 18 examples.

To try the features that need a key, set `ANTHROPIC_API_KEY` or `GEMINI_API_KEY`
in the shell before that command.

To put it online, follow [docs/deploy.md](docs/deploy.md). Sign-up can need a code
from you, or be open to everyone with a confirmed email.

## Work on it

A Go server with Postgres, and a TypeScript page without a framework, in one
Docker image. The app was first called Lemari, Indonesian for wardrobe; the Go
module and the local database still use that name.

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
[THIRD_PARTY.md](THIRD_PARTY.md) credits the model, the sample photos, the
icons and the fonts.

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

## License

[MIT](LICENSE). The third-party work in [THIRD_PARTY.md](THIRD_PARTY.md) keeps
its own license.
