package wardrobe

import (
	"context"
	"errors"
	"math"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/tanialapalelo/lemari/internal/images"
)

const (
	maxFavourites = 200
	maxNote       = 500
	maxPlace      = 80
	maxDayPhotos  = 400 << 20 // bytes per account
)

// SetWashing puts garments in the wash, or takes them out again.
func (s *Service) SetWashing(ctx context.Context, user int64, ids []int64, washing bool) error {
	if len(ids) > MaxItems {
		return InvalidError("terlalu banyak baju")
	}
	_, err := s.db.Exec(ctx, `UPDATE items SET washing = $3 WHERE user_id = $1 AND id = ANY($2)`, user, ids, washing)
	return err
}

// Favourite is an outfit to wear again.
type Favourite struct {
	ID    int64   `json:"id"`
	Items []int64 `json:"items"`
}

// Favourites lists them, the newest first. One whose clothes were all deleted is gone.
func (s *Service) Favourites(ctx context.Context, user int64) ([]Favourite, error) {
	rows, err := s.db.Query(ctx, `SELECT favourite_id, array_agg(item_id ORDER BY item_id)
		FROM favourite_pieces WHERE user_id = $1 GROUP BY favourite_id ORDER BY favourite_id DESC`, user)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Favourite])
}

// AddFavourite keeps an outfit. The same clothes twice are one favourite.
func (s *Service) AddFavourite(ctx context.Context, user int64, ids []int64) (int64, error) {
	ids = slices.Compact(slices.Sorted(slices.Values(ids)))
	if len(ids) == 0 || len(ids) > MaxOutfit {
		return 0, InvalidError("pilih satu sampai tiga belas barang")
	}
	var id int64
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, `SELECT favourite_id FROM favourite_pieces WHERE user_id = $1
			GROUP BY favourite_id HAVING array_agg(item_id ORDER BY item_id) = $2::bigint[] LIMIT 1`, user, ids).Scan(&id)
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM favourites f WHERE user_id = $1
			AND NOT EXISTS (SELECT 1 FROM favourite_pieces p WHERE p.favourite_id = f.id)`, user); err != nil {
			return err
		}
		var have int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM favourites WHERE user_id = $1`, user).Scan(&have); err != nil {
			return err
		}
		if have >= maxFavourites {
			return InvalidError("paling banyak 200 outfit favorit")
		}
		if err := tx.QueryRow(ctx, `INSERT INTO favourites (user_id) VALUES ($1) RETURNING id`, user).Scan(&id); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO favourite_pieces (favourite_id, user_id, item_id)
			SELECT $1::bigint, $2::bigint, unnest($3::bigint[])`, id, user, ids)
		return err
	})
	if notTheirs(err) {
		return 0, ErrNotFound
	}
	return id, err
}

// RemoveFavourite forgets one. The clothes stay.
func (s *Service) RemoveFavourite(ctx context.Context, user, id int64) error {
	tag, err := s.db.Exec(ctx, `DELETE FROM favourites WHERE id = $2 AND user_id = $1`, user, id)
	return affected(tag, err)
}

// Note is what was written about a day, and whether it has a photo.
type Note struct {
	Day   string `json:"day"`
	Note  string `json:"note"`
	Photo bool   `json:"photo"`
}

func (s *Service) notes(ctx context.Context, user int64, from, to time.Time) ([]Note, error) {
	rows, err := s.db.Query(ctx, `SELECT to_char(day, 'YYYY-MM-DD'), note, photo IS NOT NULL
		FROM day_notes WHERE user_id = $1 AND day BETWEEN $2 AND $3 ORDER BY day`, user, from, to)
	if err != nil {
		return nil, err
	}
	return pgx.AppendRows([]Note{}, rows, pgx.RowToStructByPos[Note])
}

// SetNote writes about a day; an empty text removes what was there. With was
// it only replaces that text, so an old page cannot undo a newer note.
func (s *Service) SetNote(ctx context.Context, user int64, day time.Time, note string, was *string) error {
	if _, err := s.cleanDay(day, nil); err != nil {
		return err
	}
	note = strings.TrimSpace(strings.Map(func(r rune) rune {
		if r == utf8.RuneError || (unicode.IsControl(r) && r != '\n' && r != '\t') {
			return -1 // pasted along from elsewhere
		}
		return r
	}, note))
	if utf8.RuneCountInString(note) > maxNote {
		return InvalidError("catatan paling panjang 500 huruf")
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if was != nil {
			if err := lock(ctx, tx, user); err != nil {
				return err
			}
			var now string
			if err := tx.QueryRow(ctx, `SELECT coalesce((SELECT note FROM day_notes WHERE user_id = $1 AND day = $2), '')`, user, day).Scan(&now); err != nil {
				return err
			}
			if now != *was && now != note {
				return ErrChanged
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO day_notes (user_id, day, note) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, day) DO UPDATE SET note = excluded.note`, user, day, note); err != nil {
			return err
		}
		return dropEmptyNote(ctx, tx, user, day)
	})
}

// SetDayPhoto keeps one photo of a day that has begun somewhere on earth.
func (s *Service) SetDayPhoto(ctx context.Context, user int64, day time.Time, photo []byte) error {
	if day.Before(firstDay) || day.After(s.now().UTC().Add(14*time.Hour)) {
		return InvalidError("foto hanya untuk hari ini atau sebelumnya")
	}
	jpg, err := images.Photo(ctx, photo, bodySide)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if err := lock(ctx, tx, user); err != nil {
			return err
		}
		var have int64
		if err := tx.QueryRow(ctx, `SELECT coalesce(sum(octet_length(photo)), 0) FROM day_notes WHERE user_id = $1 AND day <> $2`,
			user, day).Scan(&have); err != nil {
			return err
		}
		if have+int64(len(jpg)) > maxDayPhotos {
			return InvalidError("tempat untuk foto harian sudah penuh")
		}
		_, err := tx.Exec(ctx, `INSERT INTO day_notes (user_id, day, photo) VALUES ($1, $2, $3)
			ON CONFLICT (user_id, day) DO UPDATE SET photo = excluded.photo`, user, day, jpg)
		return err
	})
}

// DeleteDayPhoto removes the photo of a day; what was written stays.
func (s *Service) DeleteDayPhoto(ctx context.Context, user int64, day time.Time) error {
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE day_notes SET photo = NULL WHERE user_id = $1 AND day = $2`, user, day); err != nil {
			return err
		}
		return dropEmptyNote(ctx, tx, user, day)
	})
}

func dropEmptyNote(ctx context.Context, tx pgx.Tx, user int64, day time.Time) error {
	_, err := tx.Exec(ctx, `DELETE FROM day_notes WHERE user_id = $1 AND day = $2 AND note = '' AND photo IS NULL`, user, day)
	return err
}

// DayPhoto returns the photo of a day.
func (s *Service) DayPhoto(ctx context.Context, user int64, day time.Time) ([]byte, error) {
	var b []byte
	err := s.db.QueryRow(ctx, `SELECT photo FROM day_notes WHERE user_id = $1 AND day = $2 AND photo IS NOT NULL`, user, day).Scan(&b)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return b, err
}

// Place is where the weather is for. Without a name there is none.
type Place struct {
	Name string  `json:"name"`
	Lat  float64 `json:"lat"`
	Lon  float64 `json:"lon"`
}

// Place returns the place of an account.
func (s *Service) Place(ctx context.Context, user int64) (Place, error) {
	var p Place
	err := s.db.QueryRow(ctx, `SELECT place, latitude, longitude FROM users WHERE id = $1`, user).Scan(&p.Name, &p.Lat, &p.Lon)
	return p, err
}

// SetPlace sets where the weather is for; an empty name forgets it. Two
// decimals are plenty for a forecast and say nothing about a home.
func (s *Service) SetPlace(ctx context.Context, user int64, p Place) error {
	p.Name = strings.TrimSpace(p.Name)
	odd := func(r rune) bool { return r == utf8.RuneError || !unicode.IsPrint(r) }
	if utf8.RuneCountInString(p.Name) > maxPlace || strings.ContainsFunc(p.Name, odd) ||
		math.Abs(p.Lat) > 90 || math.Abs(p.Lon) > 180 {
		return InvalidError("kota tidak dikenal")
	}
	if p.Name == "" {
		p = Place{}
	}
	round := func(v float64) float64 { return math.Round(v*100) / 100 }
	_, err := s.db.Exec(ctx, `UPDATE users SET place = $2, latitude = $3, longitude = $4 WHERE id = $1`, user, p.Name, round(p.Lat), round(p.Lon))
	return err
}
