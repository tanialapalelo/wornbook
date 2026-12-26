package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/tanialapalelo/lemari/internal/wardrobe"
	"github.com/tanialapalelo/lemari/internal/weather"
)

// pathDay reads the {day} of the route, such as 2026-12-25.
func (d Deps) pathDay(w http.ResponseWriter, r *http.Request) (time.Time, bool) {
	day, err := time.Parse(time.DateOnly, r.PathValue("day"))
	if err != nil {
		d.fail(w, r, wardrobe.ErrNotFound)
	}
	return day, err == nil
}

func (d Deps) setWashing(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Items   []int64 `json:"items"`
		Washing bool    `json:"washing"`
	}
	if readJSON(w, r, &in) {
		d.done(w, r, d.Wardrobe.SetWashing(r.Context(), userID(r), in.Items, in.Washing))
	}
}

func (d Deps) favourites(w http.ResponseWriter, r *http.Request) {
	all, err := d.Wardrobe.Favourites(r.Context(), userID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, all)
}

func (d Deps) addFavourite(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Items []int64 `json:"items"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	id, err := d.Wardrobe.AddFavourite(r.Context(), userID(r), in.Items)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"id": id})
}

func (d Deps) removeFavourite(w http.ResponseWriter, r *http.Request) {
	d.done(w, r, d.Wardrobe.RemoveFavourite(r.Context(), userID(r), pathID(r)))
}

func (d Deps) setNote(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Note string  `json:"note"`
		Was  *string `json:"was"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	if day, ok := d.pathDay(w, r); ok {
		d.done(w, r, d.Wardrobe.SetNote(r.Context(), userID(r), day, in.Note, in.Was))
	}
}

func (d Deps) dayPhoto(w http.ResponseWriter, r *http.Request) {
	day, ok := d.pathDay(w, r)
	if !ok {
		return
	}
	photo, err := d.Wardrobe.DayPhoto(r.Context(), userID(r), day)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeImage(w, "image/jpeg", cacheNever, photo)
}

func (d Deps) setDayPhoto(w http.ResponseWriter, r *http.Request) {
	day, ok := d.pathDay(w, r)
	if !ok {
		return
	}
	done, err := d.uploads.take(r.Context(), userID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	if photo, ok := readPhoto(w, r); ok {
		d.done(w, r, d.Wardrobe.SetDayPhoto(r.Context(), userID(r), day, photo))
	}
}

func (d Deps) deleteDayPhoto(w http.ResponseWriter, r *http.Request) {
	if day, ok := d.pathDay(w, r); ok {
		d.done(w, r, d.Wardrobe.DeleteDayPhoto(r.Context(), userID(r), day))
	}
}

// weather answers with the forecast for the user's place. That it cannot be
// reached is not an error: the page works without.
func (d Deps) weather(w http.ResponseWriter, r *http.Request) {
	place, err := d.Wardrobe.Place(r.Context(), userID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	days := []weather.Day{}
	if d.Weather != nil && place.Name != "" {
		if got, err := d.Weather.Forecast(r.Context(), place.Lat, place.Lon); err == nil {
			days = got
		} else if r.Context().Err() == nil {
			d.Logger.Warn("no forecast", "err", err)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"place": place.Name, "days": days})
}

func (d Deps) findPlace(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string `json:"name"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	name := strings.TrimSpace(in.Name)
	if n := len(name); n < 2 || n > 80 {
		writeJSON(w, http.StatusOK, []weather.Place{})
		return
	}
	lang := "id"
	if w.Header().Get("Content-Language") == "en" {
		lang = "en"
	}
	if d.Weather != nil && d.asks.allow(userID(r)) {
		if places, err := d.Weather.Search(r.Context(), name, lang); err == nil {
			writeJSON(w, http.StatusOK, places)
			return
		} else if r.Context().Err() == nil {
			d.Logger.Warn("no places", "err", err)
		}
	}
	writeError(w, http.StatusBadGateway, "weather", "Kotanya tidak bisa dicari sekarang. Coba lagi nanti.")
}

func (d Deps) setPlace(w http.ResponseWriter, r *http.Request) {
	var in wardrobe.Place
	if readJSON(w, r, &in) {
		if in.Name != "" && !d.asks.allow(userID(r)) { // each new place is a forecast to fetch
			writeError(w, http.StatusTooManyRequests, "weather", "Kotanya tidak bisa dicari sekarang. Coba lagi nanti.")
			return
		}
		d.done(w, r, d.Wardrobe.SetPlace(r.Context(), userID(r), in))
	}
}
