package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/tanialapalelo/lemari/internal/ai"
	"github.com/tanialapalelo/lemari/internal/images"
	"github.com/tanialapalelo/lemari/internal/wardrobe"
)

const (
	// Item pictures never change, so the user's own browser may keep them.
	cacheItem = "private, max-age=31536000, immutable"
	// Pictures of a person are never kept outside the page that shows them.
	cacheNever = "no-store"
	// aiSide is the long side of the pictures sent to the AI services.
	aiSide = 1024
	// dressTime bounds one try-on, also when the user has left the page.
	dressTime = 100 * time.Second
)

func (d Deps) listItems(w http.ResponseWriter, r *http.Request) {
	items, err := d.Wardrobe.Items(r.Context(), userID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	if items == nil {
		items = []wardrobe.Item{}
	}
	writeJSON(w, http.StatusOK, items)
}

// addItem takes multipart/form-data: "details" (JSON), then "image".
func (d Deps) addItem(w http.ResponseWriter, r *http.Request) {
	done, err := d.picture(r)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	r.Body = http.MaxBytesReader(w, r.Body, maxPhoto)
	form, err := r.MultipartReader()
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "Isian tidak bisa dibaca.")
		return
	}
	var details wardrobe.Details
	part, err := form.NextPart()
	if err != nil || part.FormName() != "details" ||
		json.NewDecoder(http.MaxBytesReader(w, part, maxJSON)).Decode(&details) != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "Isian tidak bisa dibaca.")
		return
	}
	part, err = form.NextPart()
	if err != nil || part.FormName() != "image" {
		writeError(w, http.StatusBadRequest, "bad_request", "Fotonya belum ada.")
		return
	}
	r.Body = part
	photo, ok := readPhoto(w, r)
	if !ok {
		return
	}
	item, err := d.Wardrobe.Add(r.Context(), userID(r), details, photo)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, item)
}

func (d Deps) updateItem(w http.ResponseWriter, r *http.Request) {
	var details wardrobe.Details
	if readJSON(w, r, &details) {
		d.done(w, r, d.Wardrobe.Update(r.Context(), userID(r), pathID(r), details))
	}
}

func (d Deps) setOccasion(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name  string  `json:"name"`
		Items []int64 `json:"items"`
	}
	if readJSON(w, r, &in) {
		d.done(w, r, d.Wardrobe.SetOccasion(r.Context(), userID(r), in.Name, in.Items))
	}
}

func (d Deps) deleteItem(w http.ResponseWriter, r *http.Request) {
	d.done(w, r, d.Wardrobe.Delete(r.Context(), userID(r), pathID(r)))
}

func (d Deps) itemImage(w http.ResponseWriter, r *http.Request) {
	b, err := d.Wardrobe.Image(r.Context(), userID(r), pathID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	w.Header().Set("Vary", "Cookie") // another login must not see the kept copy
	writeImage(w, "image/png", cacheItem, b)
}

func (d Deps) replaceImage(w http.ResponseWriter, r *http.Request) {
	done, err := d.picture(r)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	photo, ok := readPhoto(w, r)
	if !ok {
		return
	}
	item, err := d.Wardrobe.ReplaceImage(r.Context(), userID(r), pathID(r), photo)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (d Deps) addSamples(w http.ResponseWriter, r *http.Request) {
	d.changeSamples(w, r, func(ctx context.Context, user int64) error {
		return d.Wardrobe.AddSamples(ctx, user, r.URL.Query().Get("set") == "pria")
	})
}

func (d Deps) removeSamples(w http.ResponseWriter, r *http.Request) {
	d.changeSamples(w, r, d.Wardrobe.RemoveSamples)
}

func (d Deps) changeSamples(w http.ResponseWriter, r *http.Request, change func(context.Context, int64) error) {
	if !d.samples.allow(userID(r)) {
		d.fail(w, r, errOften)
		return
	}
	done, err := d.uploads.take(r.Context(), userID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	d.done(w, r, change(r.Context(), userID(r)))
}

func (d Deps) outfits(w http.ResponseWriter, r *http.Request) {
	from, err1 := time.Parse(time.DateOnly, r.URL.Query().Get("from"))
	to, err2 := time.Parse(time.DateOnly, r.URL.Query().Get("to"))
	if err1 != nil || err2 != nil {
		d.fail(w, r, wardrobe.InvalidError("tanggal tidak dikenal"))
		return
	}
	history, err := d.Wardrobe.Outfits(r.Context(), userID(r), from, to)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, history)
}

func (d Deps) plan(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Items    []int64 `json:"items"`
		KeepGone bool    `json:"keepGone"`
		Occasion *string `json:"occasion"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	day, err := time.Parse(time.DateOnly, r.PathValue("day"))
	if err != nil {
		d.fail(w, r, wardrobe.ErrNotFound)
		return
	}
	d.done(w, r, d.Wardrobe.Plan(r.Context(), userID(r), day, in.Items, in.KeepGone, in.Occasion))
}

func (d Deps) setDay(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Occasion *string `json:"occasion"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	day, err := time.Parse(time.DateOnly, r.PathValue("day"))
	if err != nil {
		d.fail(w, r, wardrobe.ErrNotFound)
		return
	}
	d.done(w, r, d.Wardrobe.SetDay(r.Context(), userID(r), day, in.Occasion))
}

func (d Deps) setUsual(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Days []string `json:"days"`
	}
	if readJSON(w, r, &in) {
		d.done(w, r, d.Wardrobe.SetUsual(r.Context(), userID(r), in.Days))
	}
}

// tag asks Claude what is on a photo. The photo is not stored.
func (d Deps) tag(w http.ResponseWriter, r *http.Request) {
	if d.Tagger == nil || !d.mayUseAI(userOf(r)) {
		writeError(w, http.StatusServiceUnavailable, "off", "Pengenalan otomatis belum dinyalakan.")
		return
	}
	done, err := d.uploads.take(r.Context(), userID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	raw, ok := readPhoto(w, r)
	if !ok {
		return
	}
	photo, err := images.Photo(r.Context(), raw, aiSide)
	done() // a slow answer from Claude must not hold up the next upload
	if err == nil {
		err = d.Wardrobe.Spend(r.Context(), userID(r), "tag", d.TagLimit)
	}
	if err != nil {
		d.fail(w, r, err)
		return
	}
	tag, err := d.Tagger.Tag(r.Context(), photo, w.Header().Get("Content-Language") == "en")
	if err != nil {
		d.Logger.Error("tag failed", "err", err)
		writeError(w, http.StatusBadGateway, "ai", "Baju ini tidak berhasil dikenali. Isi sendiri, ya.")
		return
	}
	writeJSON(w, http.StatusOK, tag)
}

func (d Deps) body(w http.ResponseWriter, r *http.Request) {
	_, photo, err := d.Wardrobe.Body(r.Context(), userID(r))
	if errors.Is(err, wardrobe.ErrNotFound) {
		w.WriteHeader(http.StatusNoContent) // having no photo yet is normal, not an error
		return
	}
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeImage(w, "image/jpeg", cacheNever, photo)
}

func (d Deps) setBody(w http.ResponseWriter, r *http.Request) {
	done, err := d.picture(r)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	if photo, ok := readPhoto(w, r); ok {
		d.done(w, r, d.Wardrobe.SetBody(r.Context(), userID(r), photo))
	}
}

func (d Deps) deleteBody(w http.ResponseWriter, r *http.Request) {
	d.done(w, r, d.Wardrobe.DeleteBody(r.Context(), userID(r)))
}

// tryOn draws an outfit on the user's photo. An outfit that was drawn before
// is answered from the database and costs nothing.
func (d Deps) tryOn(w http.ResponseWriter, r *http.Request) {
	if d.Fitter == nil || !d.mayUseAI(userOf(r)) {
		writeError(w, http.StatusServiceUnavailable, "off", "Fitur ini belum dinyalakan.")
		return
	}
	var in struct {
		Items []int64 `json:"items"`
		Redo  bool    `json:"redo"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	ctx, user := r.Context(), userID(r)
	// The full pictures of an outfit are large: one outfit per account at a time.
	done, err := d.uploads.take(ctx, user)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	defer done()
	pieces, outfit, err := d.Wardrobe.Outfit(ctx, user, in.Items)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	bodyID, person, err := d.Wardrobe.Body(ctx, user)
	if errors.Is(err, wardrobe.ErrNotFound) {
		writeError(w, http.StatusConflict, "no_body", "Tambahkan foto Anda dulu.")
		return
	}
	if err != nil {
		d.fail(w, r, err)
		return
	}
	if !in.Redo {
		id, err := d.Wardrobe.FindTryOn(ctx, user, outfit)
		if err == nil {
			writeJSON(w, http.StatusOK, map[string]int64{"id": id})
			return
		}
		if !errors.Is(err, wardrobe.ErrNotFound) {
			d.fail(w, r, err)
			return
		}
	}
	garments := make([]ai.Garment, len(pieces))
	for i, p := range pieces {
		photo, err := images.Photo(ctx, p.Picture, aiSide)
		if err != nil {
			d.fail(w, r, err)
			return
		}
		garments[i] = ai.Garment{Kind: p.Type, JPEG: photo}
		pieces[i].Picture = nil // not needed while the picture is made
	}
	done()                                                 // a slow answer must not hold up the next upload
	if err := d.Wardrobe.HasSpace(ctx, user); err != nil { // before it is paid for
		d.fail(w, r, err)
		return
	}
	if err := d.Wardrobe.Spend(ctx, user, "tryon", d.TryOnLimit); err != nil {
		d.fail(w, r, err)
		return
	}
	// Paid from here on: finish and keep the picture even if the phone locks or
	// the page closes.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), dressTime)
	defer cancel()
	picture, err := d.Fitter.Dress(ctx, person, garments)
	if err != nil {
		d.Logger.Error("try-on failed", "err", err)
		writeError(w, http.StatusBadGateway, "ai", "Gambarnya tidak berhasil dibuat. Coba lagi.")
		return
	}
	id, err := d.Wardrobe.SaveTryOn(ctx, user, bodyID, pieces, outfit, picture)
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int64{"id": id})
}

func (d Deps) tryOnImage(w http.ResponseWriter, r *http.Request) {
	b, err := d.Wardrobe.TryOn(r.Context(), userID(r), pathID(r))
	if err != nil {
		d.fail(w, r, err)
		return
	}
	writeImage(w, "image/jpeg", cacheNever, b)
}

func (d Deps) done(w http.ResponseWriter, r *http.Request, err error) {
	if err != nil {
		d.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
