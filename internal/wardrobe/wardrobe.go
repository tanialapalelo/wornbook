// Package wardrobe is the clothes, the outfits by date and the try-on pictures.
// Every query takes the user's id: no row is ever reached by its own id alone.
package wardrobe

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tanialapalelo/lemari/internal/images"
	"github.com/tanialapalelo/lemari/internal/samples"
)

const (
	// MaxItems bounds how much one account can store.
	MaxItems = 400
	// MaxOutfit is one of each kind, a second bag and four pieces of jewellery.
	// With the photo of the user that is as many pictures as Gemini takes.
	MaxOutfit = 13

	itemSide = 1100
	bodySide = 1280
	maxName  = 60
	maxColor = 120 // several of them

	// NoOutfit marks a day that needs none; no occasion can have this name.
	NoOutfit = "-"

	maxOccasion  = 24
	maxOccasions = 12

	maxSpan  = 62 * 24 * time.Hour // of outfits in one answer
	maxAhead = 70 * 24 * time.Hour // that can be planned
)

var firstDay = time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)

// The values the database accepts. Occasions are only where everyone starts:
// more can be made, see SetOccasion.
var (
	Types     = []string{"atasan", "bawahan", "terusan", "luaran", "sepatu", "tas", "kerudung", "perhiasan", "topi", "sabuk"}
	Occasions = []string{"kantor", "santai", "kondangan"}
	Fits      = []string{"muat", "sempit", "longgar"}
)

// Domain errors; handlers map them to status codes.
var (
	ErrNotFound = errors.New("not found")
	ErrFull     = errors.New("the wardrobe is full")
	ErrLimit    = errors.New("daily limit reached")
	ErrNoSpace  = errors.New("no space left for any account")
	ErrPlanned  = errors.New("the date already has an outfit")
	ErrChanged  = errors.New("the note was changed elsewhere")
)

// InvalidError is a problem with what the user filled in.
type InvalidError string

func (e InvalidError) Error() string { return string(e) }

// Details are the parts of an item its owner fills in.
type Details struct {
	Name      string   `json:"name"`
	Type      string   `json:"type"`
	Color     string   `json:"color"`
	Occasions []string `json:"occasions"`
	Fit       string   `json:"fit"`
}

// Item is one garment, without its picture.
type Item struct {
	ID int64 `json:"id"`
	Details
	Sample  bool `json:"sample"`
	Washing bool `json:"washing"`
	Width   int  `json:"width"`
	Height  int  `json:"height"`
	// Photo counts how often the picture was replaced.
	Photo int `json:"photo"`
}

// Service reads and writes wardrobes.
type Service struct {
	db    *pgxpool.Pool
	now   func() time.Time
	space Space
}

// Space is how many bytes of pictures there may be.
type Space struct {
	PerUser  int64
	Newcomer int64 // the same during the first week
	Total    int64 // all accounts together, so strangers cannot fill the disk
	// Trusted emails, or "*" for everyone, are only bound by PerUser: strangers
	// must not be able to lock them out.
	Trusted map[string]bool
}

// New builds the service on a Postgres pool.
func New(db *pgxpool.Pool, now func() time.Time, space Space) *Service {
	return &Service{db: db, now: now, space: space}
}

// HasSpace fails when the account, or the whole server, may not store another
// picture. One that starts below the limit may pass it; the next one is refused.
func (s *Service) HasSpace(ctx context.Context, user int64) error { return s.hasSpace(ctx, s.db, user) }

func (s *Service) hasSpace(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, user int64) error {
	var mine, all int64
	var email string
	var fresh bool
	// octet_length reads the size only, not the picture.
	err := db.QueryRow(ctx, `SELECT (SELECT email FROM users WHERE id = $1), (SELECT created_at > now() - interval '7 days' FROM users WHERE id = $1),
		coalesce(sum(size) FILTER (WHERE user_id = $1), 0)::bigint, coalesce(sum(size), 0)::bigint FROM (
		SELECT user_id, octet_length(image) AS size FROM items
		UNION ALL SELECT user_id, octet_length(photo) FROM day_notes
		UNION ALL SELECT user_id, octet_length(image) FROM body_photos
		UNION ALL SELECT user_id, octet_length(image) FROM tryons) pictures`, user).Scan(&email, &fresh, &mine, &all)
	trusted, most := s.space.Trusted["*"] || s.space.Trusted[email], s.space.PerUser
	if fresh && !trusted {
		most = s.space.Newcomer
	}
	switch {
	case err != nil:
		return fmt.Errorf("measure pictures: %w", err)
	case mine >= most:
		return ErrFull
	case all >= s.space.Total && !trusted:
		return ErrNoSpace
	}
	return nil
}

func (d *Details) clean() error {
	d.Name, d.Color = strings.TrimSpace(d.Name), strings.TrimSpace(d.Color)
	switch {
	case d.Name == "" || utf8.RuneCountInString(d.Name) > maxName:
		return InvalidError("nama harus 1 sampai 60 huruf")
	case utf8.RuneCountInString(d.Color) > maxColor:
		return InvalidError("terlalu banyak warna")
	case !utf8.ValidString(d.Name+d.Color) || strings.ContainsRune(d.Name+d.Color, 0):
		return InvalidError("nama atau warna berisi huruf yang tidak dikenal")
	case !slices.Contains(Types, d.Type):
		return InvalidError("jenis baju tidak dikenal")
	case !slices.Contains(Fits, d.Fit):
		return InvalidError("ukuran tidak dikenal")
	}
	chosen := []string{}
	for _, o := range d.Occasions {
		o, err := cleanOccasion(o)
		if err != nil {
			return err
		}
		if !slices.Contains(chosen, o) {
			chosen = append(chosen, o)
		}
	}
	if len(chosen) > maxOccasions {
		return errOccasions
	}
	d.Occasions = chosen
	return nil
}

const errOccasions = InvalidError("paling banyak 12 acara")

// cleanOccasion writes a name one way, so "Olahraga " and "olahraga" are one.
func cleanOccasion(name string) (string, error) {
	name = strings.ToLower(strings.Join(strings.Fields(name), " "))
	odd := func(r rune) bool { return r == utf8.RuneError || !unicode.IsPrint(r) }
	switch n := utf8.RuneCountInString(name); {
	case n == 0 || n > maxOccasion:
		return "", InvalidError("nama acara harus 1 sampai 24 huruf")
	case strings.ContainsFunc(name, odd):
		return "", InvalidError("nama acara berisi huruf yang tidak dikenal")
	case name == NoOutfit:
		return "", InvalidError("nama acara harus berisi huruf")
	case name == "semua":
		return "", InvalidError("\"Semua\" sudah dipakai, pilih nama lain")
	}
	return name, nil
}

// cleanFor checks what a day is for: an occasion, "" for anything, or NoOutfit.
func cleanFor(name string) (string, error) {
	if name == "" || name == NoOutfit {
		return name, nil
	}
	return cleanOccasion(name)
}

// Items lists a wardrobe, oldest first.
func (s *Service) Items(ctx context.Context, user int64) ([]Item, error) {
	rows, err := s.db.Query(ctx, `SELECT id, name, type, color, occasions, fit, sample, washing, width, height, photo
		FROM items WHERE user_id = $1 ORDER BY id`, user)
	if err != nil {
		return nil, fmt.Errorf("list items: %w", err)
	}
	items, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (Item, error) {
		var i Item
		err := r.Scan(&i.ID, &i.Name, &i.Type, &i.Color, &i.Occasions, &i.Fit, &i.Sample, &i.Washing, &i.Width, &i.Height, &i.Photo)
		return i, err
	})
	if err != nil {
		return nil, fmt.Errorf("list items: %w", err)
	}
	return items, nil
}

// Add stores a garment with its cut-out picture.
func (s *Service) Add(ctx context.Context, user int64, d Details, picture []byte) (Item, error) {
	if err := d.clean(); err != nil {
		return Item{}, err
	}
	png, w, h, err := images.Cutout(ctx, picture, itemSide)
	if err != nil {
		return Item{}, err
	}
	var out Item
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := s.room(ctx, tx, user, 1); err != nil {
			return err
		}
		if err := mayUse(ctx, tx, user, d.Occasions...); err != nil {
			return err
		}
		out, err = insert(ctx, tx, user, d, false, png, w, h)
		return err
	})
	return out, err
}

type sample struct {
	Details
	png  []byte
	w, h int
}

// The example clothes are prepared once, for every user after that.
var (
	women = sync.OnceValues(func() ([]sample, error) { return prepare(samples.Women) })
	men   = sync.OnceValues(func() ([]sample, error) { return prepare(samples.Men) })
)

func prepare(set string) ([]sample, error) {
	all, err := samples.All(set)
	if err != nil {
		return nil, err
	}
	out := make([]sample, len(all))
	for i, p := range all {
		png, w, h, err := images.Cutout(context.Background(), p.Image, itemSide)
		if err != nil {
			return nil, fmt.Errorf("sample %s: %w", p.File, err)
		}
		out[i] = sample{Details{Name: p.Name, Type: p.Type, Color: p.Color, Occasions: p.Occasions, Fit: p.Fit}, png, w, h}
	}
	return out, nil
}

// AddSamples fills the wardrobe with one set of example clothes, once.
func (s *Service) AddSamples(ctx context.Context, user int64, forMen bool) error {
	set := women
	if forMen {
		set = men
	}
	all, err := set()
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := s.room(ctx, tx, user, len(all)); err != nil {
			return err
		}
		var have bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM items WHERE user_id = $1 AND sample)`, user).Scan(&have); err != nil || have {
			return err
		}
		for _, p := range all {
			if _, err := insert(ctx, tx, user, p.Details, true, p.png, p.w, p.h); err != nil {
				return err
			}
		}
		return nil
	})
}

// RemoveSamples deletes the example clothes, also from the saved outfits, and
// the try-ons that show them.
func (s *Service) RemoveSamples(ctx context.Context, user int64) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		// Dates of which nothing is left follow the usual week again.
		if _, err := tx.Exec(ctx, `DELETE FROM day_occasions o WHERE user_id = $1 AND day IN (
			SELECT p.day FROM outfit_pieces p LEFT JOIN items i ON i.id = p.item_id
			WHERE p.user_id = $1 GROUP BY p.day HAVING bool_and(coalesce(i.sample, false)))`, user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM outfit_pieces p USING items i
			WHERE i.id = p.item_id AND i.user_id = $1 AND i.sample`, user); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `WITH gone AS (DELETE FROM items WHERE user_id = $1 AND sample RETURNING id::text)
			DELETE FROM tryons WHERE user_id = $1 AND string_to_array(outfit, ',') && ARRAY(SELECT id FROM gone)`, user)
		return err
	})
}

// lock makes changes to one account wait for each other.
func lock(ctx context.Context, tx pgx.Tx, user int64) error {
	_, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, user)
	return err
}

// room locks the user's row, so two uploads at once cannot both take the last
// place, and checks that n more items fit.
func (s *Service) room(ctx context.Context, tx pgx.Tx, user int64, n int) error {
	if err := lock(ctx, tx, user); err != nil {
		return err
	}
	var have int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM items WHERE user_id = $1`, user).Scan(&have); err != nil {
		return err
	}
	if have+n > MaxItems {
		return ErrFull
	}
	return s.hasSpace(ctx, tx, user)
}

func insert(ctx context.Context, tx pgx.Tx, user int64, d Details, sample bool, png []byte, w, h int) (Item, error) {
	i := Item{Details: d, Sample: sample, Width: w, Height: h}
	err := tx.QueryRow(ctx, `INSERT INTO items (user_id, name, type, color, occasions, fit, sample, width, height, image)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
		user, d.Name, d.Type, d.Color, d.Occasions, d.Fit, sample, w, h, png).Scan(&i.ID)
	if err != nil {
		return Item{}, fmt.Errorf("insert item: %w", err)
	}
	return i, nil
}

// Update changes the details of one garment.
func (s *Service) Update(ctx context.Context, user, id int64, d Details) error {
	if err := d.clean(); err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := mayUse(ctx, tx, user, d.Occasions...); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE items SET name = $3, type = $4, color = $5, occasions = $6, fit = $7
			WHERE id = $2 AND user_id = $1`, user, id, d.Name, d.Type, d.Color, d.Occasions, d.Fit)
		return affected(tag, err)
	})
}

// ReplaceImage gives a garment another picture. It stays the same garment, so its
// outfits stay too; only the try-ons that show the old picture go. Example
// clothes keep theirs, because they disappear together.
func (s *Service) ReplaceImage(ctx context.Context, user, id int64, picture []byte) (Item, error) {
	png, w, h, err := images.Cutout(ctx, picture, itemSide)
	if err != nil {
		return Item{}, err
	}
	i := Item{ID: id, Width: w, Height: h}
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := s.room(ctx, tx, user, 0); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, `UPDATE items SET image = $3, width = $4, height = $5, photo = photo + 1
			WHERE id = $2 AND user_id = $1 AND NOT sample
			RETURNING name, type, color, occasions, fit, washing, photo`, user, id, png, w, h).
			Scan(&i.Name, &i.Type, &i.Color, &i.Occasions, &i.Fit, &i.Washing, &i.Photo)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		return dropTryOns(ctx, tx, user, id)
	})
	return i, err
}

// dropTryOns deletes the pictures that show a garment.
func dropTryOns(ctx context.Context, tx pgx.Tx, user, id int64) error {
	_, err := tx.Exec(ctx, `DELETE FROM tryons WHERE user_id = $1 AND $2 = ANY(string_to_array(outfit, ','))`,
		user, strconv.FormatInt(id, 10))
	return err
}

// mayUse checks that new occasions still fit in the account. It locks the
// user's row, so two requests at once cannot both take the last place.
func mayUse(ctx context.Context, tx pgx.Tx, user int64, names ...string) error {
	if err := lock(ctx, tx, user); err != nil {
		return err
	}
	var have, added int
	if err := tx.QueryRow(ctx, `WITH have AS (SELECT DISTINCT unnest(occasions) AS o FROM items WHERE user_id = $1)
		SELECT (SELECT count(*) FROM have), (SELECT count(*) FROM unnest($2::text[]) n WHERE n NOT IN (SELECT o FROM have))`,
		user, append([]string{}, names...)).Scan(&have, &added); err != nil {
		return err
	}
	if added > 0 && have+added > maxOccasions {
		return errOccasions
	}
	return nil
}

// SetOccasion makes exactly these garments suit an occasion. An occasion
// exists as long as something suits it, so an empty list removes it.
func (s *Service) SetOccasion(ctx context.Context, user int64, name string, ids []int64) error {
	name, err := cleanOccasion(name)
	if err != nil {
		return err
	}
	if len(ids) > MaxItems {
		return InvalidError("terlalu banyak baju")
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if len(ids) > 0 {
			if err := mayUse(ctx, tx, user, name); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `UPDATE items SET occasions = CASE WHEN id = ANY($3) THEN array_append(occasions, $2) ELSE array_remove(occasions, $2) END
			WHERE user_id = $1 AND (id = ANY($3)) <> ($2 = ANY(occasions))`, user, name, append([]int64{}, ids...))
		// The samples can bring an account past the limit, and then one garment too.
		if pg := (*pgconn.PgError)(nil); errors.As(err, &pg) && pg.ConstraintName == "items_occasions_check" {
			return errOccasions
		}
		return err
	})
}

// Delete removes one garment and the try-ons that show it: nothing would lead
// to those pictures any more. Saved outfits keep its name.
func (s *Service) Delete(ctx context.Context, user, id int64) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE outfit_pieces p SET name = i.name FROM items i
			WHERE i.id = $2 AND i.user_id = $1 AND p.item_id = i.id`, user, id); err != nil {
			return err
		}
		if err := dropTryOns(ctx, tx, user, id); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM items WHERE id = $2 AND user_id = $1`, user, id)
		return affected(tag, err)
	})
}

// Image returns the cut-out PNG of one garment.
func (s *Service) Image(ctx context.Context, user, id int64) ([]byte, error) {
	return s.blob(ctx, `SELECT image FROM items WHERE id = $2 AND user_id = $1`, user, id)
}

// Outfit is what was planned or worn on one date, and what for.
type Outfit struct {
	Day   string   `json:"day"` // such as 2026-12-25
	Items []int64  `json:"items"`
	Gone  []string `json:"gone"` // names of garments deleted since
	// Occasion is nil when nothing was chosen for this date: it follows the usual week.
	Occasion *string `json:"occasion"`
}

// History is the outfits and notes of some dates, and the first date there is any.
type History struct {
	First string   `json:"first"` // empty when nothing was ever saved
	Days  []Outfit `json:"days"`
	Usual []string `json:"usual"` // what each weekday is for, Monday first
	Notes []Note   `json:"notes"`
}

// Outfits lists the saved outfits from one date up to and including another.
func (s *Service) Outfits(ctx context.Context, user int64, from, to time.Time) (History, error) {
	h := History{Days: []Outfit{}}
	if to.Before(from) || to.Sub(from) > maxSpan {
		return h, InvalidError("rentang tanggal paling panjang dua bulan")
	}
	if err := s.db.QueryRow(ctx, `SELECT usual_week,
			coalesce(to_char(least((SELECT min(day) FROM outfit_pieces WHERE user_id = $1), (SELECT min(day) FROM day_notes WHERE user_id = $1)), 'YYYY-MM-DD'), '')
		FROM users WHERE id = $1`, user).Scan(&h.Usual, &h.First); err != nil {
		return h, fmt.Errorf("read first outfit: %w", err)
	}
	rows, err := s.db.Query(ctx, `SELECT to_char(day, 'YYYY-MM-DD'), coalesce(items, '{}'), coalesce(gone, '{}'), occasion
		FROM (SELECT day, array_agg(item_id ORDER BY item_id) FILTER (WHERE item_id IS NOT NULL) AS items,
				array_agg(coalesce(name, '') ORDER BY id) FILTER (WHERE item_id IS NULL) AS gone
			FROM outfit_pieces WHERE user_id = $1 AND day BETWEEN $2 AND $3 GROUP BY day) p
		FULL JOIN (SELECT day, occasion FROM day_occasions WHERE user_id = $1 AND day BETWEEN $2 AND $3) o USING (day)
		ORDER BY day`, user, from, to)
	if err != nil {
		return h, fmt.Errorf("read outfits: %w", err)
	}
	var o Outfit
	_, err = pgx.ForEachRow(rows, []any{&o.Day, &o.Items, &o.Gone, &o.Occasion}, func() error {
		h.Days = append(h.Days, o)
		o = Outfit{}
		return nil
	})
	if err == nil {
		h.Notes, err = s.notes(ctx, user, from, to)
	}
	return h, err
}

// SetUsual sets what each weekday is for, Monday first.
func (s *Service) SetUsual(ctx context.Context, user int64, days []string) error {
	if len(days) != 7 {
		return InvalidError("seminggu ada tujuh hari")
	}
	week := make([]string, len(days))
	for i, name := range days {
		var err error
		if week[i], err = cleanFor(name); err != nil {
			return err
		}
	}
	_, err := s.db.Exec(ctx, `UPDATE users SET usual_week = $2 WHERE id = $1`, user, week)
	return err
}

// Plan sets the outfit of one date and what it is for; no ids clears the
// outfit, and no occasion lets the date follow the usual week. For a day gone
// by the names of garments deleted since can be kept: they were worn too.
func (s *Service) Plan(ctx context.Context, user int64, day time.Time, ids []int64, keepGone bool, occasion *string) error {
	occasion, err := s.cleanDay(day, occasion)
	if err != nil {
		return err
	}
	if len(ids) > MaxOutfit {
		return InvalidError("satu outfit paling banyak tiga belas barang")
	}
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM outfit_pieces WHERE user_id = $1 AND day = $2 AND NOT ($3 AND item_id IS NULL)`,
			user, day, keepGone); err != nil {
			return err
		}
		if err := setOccasionOf(ctx, tx, user, day, occasion); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO outfit_pieces (user_id, day, item_id)
			SELECT DISTINCT $1::bigint, $2::date, unnest($3::bigint[])`, user, day, ids)
		return err
	})
	if notTheirs(err) {
		return ErrNotFound
	}
	return err
}

// notTheirs recognises the foreign key that keeps other people's clothes out.
func notTheirs(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23503"
}

// SetDay says what a date without an outfit is for; nil lets it follow the
// usual week. It never touches an outfit, such as one just saved on a phone.
func (s *Service) SetDay(ctx context.Context, user int64, day time.Time, occasion *string) error {
	occasion, err := s.cleanDay(day, occasion)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		var planned bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM outfit_pieces WHERE user_id = $1 AND day = $2)`, user, day).Scan(&planned); err != nil {
			return err
		}
		if planned {
			return ErrPlanned
		}
		return setOccasionOf(ctx, tx, user, day, occasion)
	})
}

func (s *Service) cleanDay(day time.Time, occasion *string) (*string, error) {
	if day.Before(firstDay) || day.After(s.now().Add(maxAhead)) {
		return nil, InvalidError("tanggal ini terlalu jauh")
	}
	if occasion == nil {
		return nil, nil
	}
	name, err := cleanFor(*occasion)
	return &name, err
}

func setOccasionOf(ctx context.Context, tx pgx.Tx, user int64, day time.Time, occasion *string) error {
	if occasion == nil {
		_, err := tx.Exec(ctx, `DELETE FROM day_occasions WHERE user_id = $1 AND day = $2`, user, day)
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO day_occasions (user_id, day, occasion) VALUES ($1, $2, $3)
		ON CONFLICT (user_id, day) DO UPDATE SET occasion = excluded.occasion`, user, day, *occasion)
	return err
}

// Limit is how many paid calls of one kind a day allows.
type Limit struct {
	PerUser int
	Total   int // all accounts together, so more accounts never cost more
}

// Spend counts one paid AI call and fails when today's limit is used up. Only
// one request at a time gets to check and count, so parallel ones cannot pass.
func (s *Service) Spend(ctx context.Context, user int64, kind string, limit Limit) error {
	day := s.now().UTC()
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('ai_usage'))`); err != nil {
			return err
		}
		var mine, all int
		if err := tx.QueryRow(ctx, `SELECT coalesce(sum(calls) FILTER (WHERE user_id = $1), 0), coalesce(sum(calls), 0)
			FROM ai_usage WHERE day = $2 AND kind = $3`, user, day, kind).Scan(&mine, &all); err != nil {
			return err
		}
		if mine >= limit.PerUser || all >= limit.Total {
			return ErrLimit
		}
		_, err := tx.Exec(ctx, `INSERT INTO ai_usage AS a (user_id, day, kind, calls) VALUES ($1, $2, $3, 1)
			ON CONFLICT (user_id, day, kind) DO UPDATE SET calls = a.calls + 1`, user, day, kind)
		return err
	})
	if err != nil && !errors.Is(err, ErrLimit) {
		return fmt.Errorf("count ai call: %w", err)
	}
	return err
}

// SetBody stores the photo used for try-ons. Pictures made from the old one go.
func (s *Service) SetBody(ctx context.Context, user int64, photo []byte) error {
	jpg, err := images.Photo(ctx, photo, bodySide)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		// First, as everywhere: the try-ons go with the photo, and Delete takes them after this.
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM body_photos WHERE user_id = $1`, user); err != nil {
			return err
		}
		if err := s.hasSpace(ctx, tx, user); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO body_photos (user_id, image) VALUES ($1, $2)`, user, jpg)
		return err
	})
}

// DeleteBody removes the photo and every picture made from it.
func (s *Service) DeleteBody(ctx context.Context, user int64) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM body_photos WHERE user_id = $1`, user)
		return err
	})
}

// Body returns the photo and its id, which changes when it is replaced.
func (s *Service) Body(ctx context.Context, user int64) (id int64, photo []byte, err error) {
	err = s.db.QueryRow(ctx, `SELECT id, image FROM body_photos WHERE user_id = $1`, user).Scan(&id, &photo)
	if errors.Is(err, pgx.ErrNoRows) {
		err = ErrNotFound
	}
	return id, photo, err
}

// Piece is one garment of an outfit with its picture.
type Piece struct {
	ID      int64
	Photo   int // which photo of the garment, see Item
	Type    string
	Picture []byte
}

// Outfit returns the garments with these ids, and the name their try-on is
// stored under. It fails unless every one belongs to the user.
func (s *Service) Outfit(ctx context.Context, user int64, ids []int64) ([]Piece, string, error) {
	ids = slices.Compact(slices.Sorted(slices.Values(ids)))
	if len(ids) == 0 || len(ids) > MaxOutfit {
		return nil, "", InvalidError("pilih satu sampai tiga belas barang")
	}
	rows, err := s.db.Query(ctx, `SELECT id, photo, type, image FROM items WHERE user_id = $1 AND id = ANY($2) ORDER BY id`, user, ids)
	if err != nil {
		return nil, "", err
	}
	pieces, err := pgx.CollectRows(rows, pgx.RowToStructByPos[Piece])
	if err != nil {
		return nil, "", err
	}
	if len(pieces) != len(ids) {
		return nil, "", ErrNotFound
	}
	name := make([]string, len(ids))
	for n, id := range ids {
		name[n] = strconv.FormatInt(id, 10)
	}
	return pieces, strings.Join(name, ","), nil
}

// FindTryOn returns the id of the picture already made for an outfit.
func (s *Service) FindTryOn(ctx context.Context, user int64, outfit string) (int64, error) {
	var id int64
	err := s.db.QueryRow(ctx, `SELECT id FROM tryons WHERE user_id = $1 AND outfit = $2`, user, outfit).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNotFound
	}
	return id, err
}

// SaveTryOn keeps a generated picture, but only while the photos it was made
// from are still the current ones: a change must win over a slow call.
func (s *Service) SaveTryOn(ctx context.Context, user, body int64, pieces []Piece, outfit string, picture []byte) (int64, error) {
	ids, photos := make([]int64, len(pieces)), make([]int, len(pieces))
	for i, p := range pieces {
		ids[i], photos[i] = p.ID, p.Photo
	}
	jpg, err := images.Photo(ctx, picture, bodySide)
	if err != nil {
		return 0, err
	}
	var id int64
	err = pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT 1 FROM body_photos WHERE user_id = $1 AND id = $2`, user, body).Scan(&n); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM items JOIN unnest($2::bigint[], $3::int[]) AS p (id, photo) USING (id, photo)
			WHERE user_id = $1`, user, ids, photos).Scan(&n); err != nil {
			return err
		}
		if n != len(pieces) {
			return ErrNotFound
		}
		return tx.QueryRow(ctx, `INSERT INTO tryons (user_id, outfit, image) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, outfit) DO UPDATE SET image = excluded.image RETURNING id`, user, outfit, jpg).Scan(&id)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNotFound
	}
	return id, err
}

// TryOn returns one generated picture.
func (s *Service) TryOn(ctx context.Context, user, id int64) ([]byte, error) {
	return s.blob(ctx, `SELECT image FROM tryons WHERE id = $2 AND user_id = $1`, user, id)
}

func (s *Service) blob(ctx context.Context, query string, user, id int64) ([]byte, error) {
	var b []byte
	err := s.db.QueryRow(ctx, query, user, id).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return b, err
}

func affected(tag pgconn.CommandTag, err error) error {
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
