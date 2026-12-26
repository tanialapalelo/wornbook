// Package httpapi turns HTTP requests into calls on services and writes JSON
// back. Business rules live in the services; handlers parse, call and respond.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"strconv"

	"github.com/tanialapalelo/lemari/internal/ai"
	"github.com/tanialapalelo/lemari/internal/auth"
	"github.com/tanialapalelo/lemari/internal/images"
	"github.com/tanialapalelo/lemari/internal/wardrobe"
	"github.com/tanialapalelo/lemari/internal/weather"
)

// Tagger describes a garment on a photo.
type Tagger interface {
	Tag(ctx context.Context, jpeg []byte, english bool) (ai.Tag, error)
}

// Fitter draws an outfit on a person.
type Fitter interface {
	Dress(ctx context.Context, person []byte, garments []ai.Garment) ([]byte, error)
}

// Weather finds places and tells the weather there.
type Weather interface {
	Search(ctx context.Context, name, lang string) ([]weather.Place, error)
	Forecast(ctx context.Context, lat, lon float64) ([]weather.Day, error)
}

// Deps are the things the handlers need.
type Deps struct {
	DB       interface{ Ping(context.Context) error }
	Static   fs.FS // the built web app; empty serves a placeholder page
	Logger   *slog.Logger
	Version  string
	Auth     *auth.Service
	Wardrobe *wardrobe.Service
	// Tagger and Fitter are nil when their API key is not set.
	Tagger     Tagger
	TagLimit   wardrobe.Limit
	Fitter     Fitter
	TryOnLimit wardrobe.Limit
	Weather    Weather
	// TrustProxy reads the client address from X-Forwarded-For. Set it only
	// when a proxy is the sole way in.
	TrustProxy bool
	// Trusted has the emails that may use Tagger and Fitter, which cost money;
	// "*" is everyone.
	Trusted map[string]bool
	// Contact is the email shown on the privacy page.
	Contact string
	// CountID is given to the page, which counts visits under it; empty is off.
	CountID string

	uploads  *turns
	writes   *turns
	asks     *asks
	pictures *asks
	samples  *asks
}

// New returns the root handler: /api/* for the API, everything else for the
// embedded web app.
func New(d Deps) http.Handler {
	d.uploads, d.writes = newTurns(1, 12), newTurns(4, 0)
	d.asks, d.pictures, d.samples = &asks{most: maxAsks}, &asks{most: maxPictures}, &asks{most: maxSamples}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", d.health)
	mux.HandleFunc("POST /api/auth/signup", d.signUp)
	mux.HandleFunc("POST /api/auth/login", d.login)
	mux.HandleFunc("POST /api/auth/logout", d.logout)
	mux.HandleFunc("POST /api/auth/forget", d.forget)
	mux.HandleFunc("GET /api/auth/session", d.session)
	mux.HandleFunc("GET /api/auth/puzzle", d.puzzle)
	mux.HandleFunc("POST /api/auth/link", d.sendLink)
	mux.HandleFunc("POST /api/auth/link/email", d.linkEmail)
	mux.HandleFunc("POST /api/auth/password", d.useLink)
	mux.HandleFunc("PUT /api/password", d.changePassword)
	mux.HandleFunc("POST /api/account/delete", d.deleteAccount)
	mux.HandleFunc("GET /api/items", d.listItems)
	mux.HandleFunc("POST /api/items", d.addItem)
	mux.HandleFunc("PUT /api/items/{id}", d.updateItem)
	mux.HandleFunc("DELETE /api/items/{id}", d.deleteItem)
	mux.HandleFunc("GET /api/items/{id}/image", d.itemImage)
	mux.HandleFunc("PUT /api/items/{id}/image", d.replaceImage)
	mux.HandleFunc("PUT /api/occasions", d.setOccasion)
	mux.HandleFunc("POST /api/samples", d.addSamples)
	mux.HandleFunc("DELETE /api/samples", d.removeSamples)
	mux.HandleFunc("POST /api/tag", d.tag)
	mux.HandleFunc("GET /api/outfits", d.outfits)
	mux.HandleFunc("PUT /api/outfits/{day}", d.plan)
	mux.HandleFunc("PUT /api/days/{day}", d.setDay)
	mux.HandleFunc("PUT /api/week", d.setUsual)
	mux.HandleFunc("PUT /api/laundry", d.setWashing)
	mux.HandleFunc("GET /api/favourites", d.favourites)
	mux.HandleFunc("POST /api/favourites", d.addFavourite)
	mux.HandleFunc("DELETE /api/favourites/{id}", d.removeFavourite)
	mux.HandleFunc("PUT /api/days/{day}/note", d.setNote)
	mux.HandleFunc("GET /api/days/{day}/photo", d.dayPhoto)
	mux.HandleFunc("PUT /api/days/{day}/photo", d.setDayPhoto)
	mux.HandleFunc("DELETE /api/days/{day}/photo", d.deleteDayPhoto)
	mux.HandleFunc("GET /api/weather", d.weather)
	mux.HandleFunc("POST /api/places", d.findPlace)
	mux.HandleFunc("PUT /api/place", d.setPlace)
	mux.HandleFunc("GET /api/body", d.body)
	mux.HandleFunc("PUT /api/body", d.setBody)
	mux.HandleFunc("DELETE /api/body", d.deleteBody)
	mux.HandleFunc("POST /api/tryon", d.tryOn)
	mux.HandleFunc("GET /api/tryon/{id}/image", d.tryOnImage)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) {
		writeError(w, http.StatusNotFound, "not_found", "Alamat ini tidak ada.")
	})
	mux.Handle("/", spaHandler(d.Static))

	// Writes from another site are refused by the browser's own Sec-Fetch-Site
	// or Origin header. SameSite cookies alone would let a sibling subdomain in.
	csrf := http.NewCrossOriginProtection()
	return d.securityHeaders(inLanguage(csrf.Handler(d.requireSession(mux))))
}

const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self'; " +
	"img-src 'self' blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; " +
	"base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

func (d Deps) securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("Cross-Origin-Resource-Policy", "same-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		if d.TrustProxy {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		next.ServeHTTP(w, r)
	})
}

func (d Deps) health(w http.ResponseWriter, r *http.Request) {
	if err := d.DB.Ping(r.Context()); err != nil {
		writeError(w, http.StatusServiceUnavailable, "database", "database unreachable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "version": d.Version})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	if en := english[message]; en != "" && w.Header().Get("Content-Language") == "en" {
		message = en
	}
	writeJSON(w, status, map[string]string{"error": code, "message": message})
}

// fail answers with the status that fits err. Anything unexpected is logged
// and hidden from the caller.
func (d Deps) fail(w http.ResponseWriter, r *http.Request, err error) {
	var invalid wardrobe.InvalidError
	switch {
	case errors.As(err, &invalid):
		writeError(w, http.StatusBadRequest, "invalid", string(invalid))
	case errors.Is(err, images.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid_photo", "Foto ini tidak bisa dibaca. Pakai JPEG atau PNG.")
	case errors.Is(err, wardrobe.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "Tidak ditemukan.")
	case errors.Is(err, wardrobe.ErrFull):
		writeError(w, http.StatusConflict, "full", "Lemari sudah penuh. Hapus baju yang tidak dipakai dulu.")
	case errors.Is(err, errBusy):
		w.Header().Set("Retry-After", "30")
		writeError(w, http.StatusServiceUnavailable, "busy", "Sedang ramai. Coba lagi sebentar lagi.")
	case errors.Is(err, errOften):
		w.Header().Set("Retry-After", "3600")
		writeError(w, http.StatusTooManyRequests, "often", "Terlalu banyak permintaan. Coba lagi satu jam lagi.")
	case errors.Is(err, wardrobe.ErrNoSpace):
		d.Logger.Error("the space for pictures is used up", "setting", "STORAGE_TOTAL_MB")
		writeError(w, http.StatusServiceUnavailable, "no_space", "Wornbook sedang kehabisan tempat untuk foto. Coba lagi nanti.")
	case errors.Is(err, wardrobe.ErrChanged):
		writeError(w, http.StatusConflict, "changed", "Catatan ini sudah diubah di perangkat lain.")
	case errors.Is(err, wardrobe.ErrPlanned):
		writeError(w, http.StatusConflict, "planned", "Tanggal ini sudah punya outfit.")
	case errors.Is(err, wardrobe.ErrLimit):
		writeError(w, http.StatusTooManyRequests, "limit", "Jatah hari ini sudah habis. Coba lagi besok.")
	default:
		if r.Context().Err() == nil {
			d.Logger.Error("request failed", "route", r.Pattern, "err", err)
		}
		writeError(w, http.StatusInternalServerError, "internal", "Ada yang salah di server. Coba lagi.")
	}
}

// errOften means an account did something too often this hour.
var errOften = errors.New("too often this hour")

// picture waits for the user's turn to store one. Call the returned function to
// end the turn.
func (d Deps) picture(r *http.Request) (func(), error) {
	if !d.pictures.allow(userID(r)) {
		return nil, errOften
	}
	return d.uploads.take(r.Context(), userID(r))
}

const (
	maxJSON  = 8 << 10
	maxPhoto = 10 << 20
)

func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSON))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "Isian tidak bisa dibaca.")
		return false
	}
	return true
}

func readPhoto(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhoto))
	if err != nil {
		var big *http.MaxBytesError
		if errors.As(err, &big) {
			writeError(w, http.StatusRequestEntityTooLarge, "too_large", "Foto terlalu besar, paling besar 10 MB.")
		} else {
			writeError(w, http.StatusBadRequest, "bad_request", "Foto tidak terkirim utuh.")
		}
		return nil, false
	}
	return b, true
}

// pathID reads the {id} of the route; 0 never matches a row.
func pathID(r *http.Request) int64 {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0
	}
	return id
}

func writeImage(w http.ResponseWriter, kind, cache string, b []byte) {
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	w.Header().Set("Cache-Control", cache)
	_, _ = w.Write(b) //nolint:gosec // G705: a picture this server encoded, sent as image/* with nosniff
}
