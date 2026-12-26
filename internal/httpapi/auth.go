package httpapi

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"

	"github.com/tanialapalelo/lemari/internal/auth"
)

// The __Host- prefix makes browsers refuse this cookie unless it came over a
// secure connection from exactly this host, so a sibling subdomain cannot set it.
const sessionCookie = "__Host-session"

func (d Deps) signUp(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s, err := d.Auth.SignUp(r.Context(), in.Email, in.Password, in.Code, clientIP(r, d.TrustProxy))
	d.answerLogin(w, r, s, err)
}

func (d Deps) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s, err := d.Auth.Login(r.Context(), in.Email, in.Password, clientIP(r, d.TrustProxy))
	d.answerLogin(w, r, s, err)
}

func (d Deps) answerLogin(w http.ResponseWriter, r *http.Request, s auth.Session, err error) {
	switch {
	case errors.Is(err, auth.ErrRateLimited):
		w.Header().Set("Retry-After", "600")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "Terlalu banyak percobaan. Coba lagi 10 menit lagi.")
	case errors.Is(err, auth.ErrWrongCode):
		writeError(w, http.StatusForbidden, "wrong_code", "Kode undangan salah.")
	case errors.Is(err, auth.ErrInvalidEmail):
		writeError(w, http.StatusBadRequest, "invalid_email", "Alamat email ini tidak benar.")
	case errors.Is(err, auth.ErrWeakPassword):
		writeError(w, http.StatusBadRequest, "weak_password", "Kata sandi harus 10 sampai 128 karakter.")
	case errors.Is(err, auth.ErrEmailTaken):
		writeError(w, http.StatusConflict, "email_taken", "Email ini sudah punya akun. Masuk saja.")
	case errors.Is(err, auth.ErrLink):
		writeError(w, http.StatusGone, "link", "Tautan ini sudah dipakai atau kedaluwarsa. Minta yang baru.")
	case errors.Is(err, auth.ErrMailbox):
		writeError(w, http.StatusConflict, "mailbox", "Kotak email ini sudah punya akun dengan alamat lain.")
	case errors.Is(err, auth.ErrFull):
		d.Logger.Error("an account was refused", "setting", "MAX_ACCOUNTS")
		writeError(w, http.StatusServiceUnavailable, "accounts_full", "Belum ada tempat untuk akun baru. Coba lagi nanti.")
	case errors.Is(err, auth.ErrInvalidCredentials):
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "Email atau kata sandi salah.")
	case err != nil:
		d.fail(w, r, err)
	default:
		http.SetCookie(w, newCookie(s.Token, int(auth.SessionLifetime.Seconds())))
		writeJSON(w, http.StatusOK, d.describe(s.User))
	}
}

// changePassword answers a wrong current password with 403, not 401: the page
// takes a 401 as the end of the login.
func (d Deps) changePassword(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Old string `json:"old"`
		New string `json:"new"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s, err := d.Auth.ChangePassword(r.Context(), userID(r), in.Old, in.New)
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials):
		writeError(w, http.StatusForbidden, "wrong_password", "Kata sandi yang sekarang salah.")
	case errors.Is(err, auth.ErrSamePassword):
		writeError(w, http.StatusBadRequest, "same_password", "Kata sandi barunya masih sama dengan yang lama.")
	case err != nil:
		d.answerLogin(w, r, auth.Session{}, err)
	default:
		http.SetCookie(w, newCookie(s.Token, int(auth.SessionLifetime.Seconds())))
		w.WriteHeader(http.StatusNoContent)
	}
}

func (d Deps) puzzle(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"puzzle": d.Auth.Puzzle(), "bits": auth.PuzzleBits})
}

// sendLink emails a link to choose a password. It answers the same whether or
// not the email has an account.
func (d Deps) sendLink(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email  string `json:"email"`
		Puzzle string `json:"puzzle"`
		Answer string `json:"answer"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	err := d.Auth.SendLink(r.Context(), in.Email, in.Puzzle, in.Answer, clientIP(r, d.TrustProxy), w.Header().Get("Content-Language") == "en")
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, auth.ErrNoMail):
		writeError(w, http.StatusServiceUnavailable, "off", "Fitur ini belum dinyalakan.")
	case errors.Is(err, auth.ErrPuzzle):
		writeError(w, http.StatusBadRequest, "puzzle", "Pemeriksaan browser gagal. Coba lagi.")
	case errors.Is(err, auth.ErrRateLimited):
		w.Header().Set("Retry-After", "3600")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "Terlalu banyak permintaan. Coba lagi satu jam lagi.")
	case errors.Is(err, auth.ErrMailFull):
		d.Logger.Error("no more emails today", "setting", "MAIL_DAILY_TOTAL")
		writeError(w, http.StatusTooManyRequests, "mail_full", "Hari ini tidak bisa mengirim email lagi. Coba lagi besok.")
	default:
		d.answerLogin(w, r, auth.Session{}, err)
	}
}

// linkEmail says which account an emailed link is for.
func (d Deps) linkEmail(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token string `json:"token"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	email, err := d.Auth.LinkEmail(r.Context(), in.Token, clientIP(r, d.TrustProxy))
	if err != nil {
		d.answerLogin(w, r, auth.Session{}, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"email": email})
}

// useLink sets the password that belongs to an emailed link, and logs in.
func (d Deps) useLink(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	s, err := d.Auth.UseLink(r.Context(), in.Token, in.Password, clientIP(r, d.TrustProxy))
	d.answerLogin(w, r, s, err)
}

func (d Deps) deleteAccount(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Password string `json:"password"`
	}
	if !readJSON(w, r, &in) {
		return
	}
	err := d.Auth.DeleteAccount(r.Context(), userID(r), in.Password)
	switch {
	case errors.Is(err, auth.ErrInvalidCredentials):
		writeError(w, http.StatusForbidden, "wrong_password", "Kata sandi yang sekarang salah.")
	case err != nil:
		d.answerLogin(w, r, auth.Session{}, err)
	default:
		http.SetCookie(w, newCookie("", -1))
		w.WriteHeader(http.StatusNoContent)
	}
}

func (d Deps) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		if err := d.Auth.Logout(r.Context(), c.Value); err != nil {
			d.fail(w, r, err)
			return
		}
	}
	http.SetCookie(w, newCookie("", -1))
	w.WriteHeader(http.StatusNoContent)
}

// forget lets the browser drop the photos it kept, so they do not stay behind
// on a shared computer. The browser holds this answer back until its whole
// cache is searched, which takes seconds: the page does not wait for it.
func (d Deps) forget(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Clear-Site-Data", `"cache"`)
	w.WriteHeader(http.StatusNoContent)
}

// session says who is logged in, or {"user": null}, always with 200: the page
// asks on every load, and a 401 there would show up as a console error. "ended"
// tells a browser that was logged in to drop the photos it kept.
func (d Deps) session(w http.ResponseWriter, r *http.Request) {
	user, err := d.user(r)
	switch {
	case errors.Is(err, auth.ErrNoSession):
		_, err := r.Cookie(sessionCookie)
		answer := d.site()
		answer["user"], answer["ended"] = nil, err == nil
		writeJSON(w, http.StatusOK, answer)
	case err != nil:
		d.fail(w, r, err)
	default:
		writeJSON(w, http.StatusOK, d.describe(user))
	}
}

func (d Deps) describe(u auth.User) map[string]any {
	answer := d.site()
	answer["user"] = map[string]any{"id": u.ID, "email": u.Email}
	answer["features"] = map[string]bool{"tag": d.Tagger != nil && d.mayUseAI(u), "tryon": d.Fitter != nil && d.mayUseAI(u)}
	return answer
}

// site is what everyone gets to know, logged in or not.
func (d Deps) site() map[string]any {
	return map[string]any{"count": d.CountID, "contact": d.Contact, "signup": d.Auth.SignupMode(), "mail": d.Auth.Mails()}
}

func (d Deps) mayUseAI(u auth.User) bool { return d.Trusted["*"] || d.Trusted[u.Email] }

func (d Deps) user(r *http.Request) (auth.User, error) {
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		return auth.User{}, auth.ErrNoSession
	}
	return d.Auth.UserForToken(r.Context(), c.Value)
}

type userKey struct{}

func userOf(r *http.Request) auth.User {
	u, _ := r.Context().Value(userKey{}).(auth.User)
	return u
}

func userID(r *http.Request) int64 { return userOf(r).ID }

// requireSession guards the whole /api tree except health and /api/auth/*, so
// a route added later is protected by default.
func (d Deps) requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if !strings.HasPrefix(p, "/api/") || p == "/api/health" || strings.HasPrefix(p, "/api/auth/") {
			next.ServeHTTP(w, r)
			return
		}
		user, err := d.user(r)
		if errors.Is(err, auth.ErrNoSession) {
			writeError(w, http.StatusUnauthorized, "unauthorized", "Masuk dulu.")
			return
		}
		if err != nil {
			d.fail(w, r, err)
			return
		}
		// A tab that still shows another account must not read or write this one.
		if shown := r.Header.Get("X-Account"); shown != "" && shown != strconv.FormatInt(user.ID, 10) {
			writeError(w, http.StatusUnauthorized, "other_account", "Masuk dulu.")
			return
		}
		// The AI calls take long and wait for nothing the others need.
		if r.Method != http.MethodGet && p != "/api/tag" && p != "/api/tryon" {
			done, err := d.writes.take(r.Context(), user.ID)
			if err != nil {
				d.fail(w, r, err)
				return
			}
			defer done()
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, user)))
	})
}

func newCookie(value string, maxAge int) *http.Cookie {
	return &http.Cookie{
		Name: sessionCookie, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode,
	}
}

// clientIP is the caller's address for rate limiting. Behind a proxy the last
// X-Forwarded-For entry is the one that proxy itself appended.
func clientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if xff := r.Header.Values("X-Forwarded-For"); len(xff) > 0 {
			parts := strings.Split(xff[len(xff)-1], ",")
			return network(strings.TrimSpace(parts[len(parts)-1]))
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return network(host)
}

// network groups IPv6 addresses by /64: one connection usually owns all of it
// and could otherwise use a new address for every attempt.
func network(ip string) string {
	addr, err := netip.ParseAddr(ip)
	if err != nil || addr.Unmap().Is4() {
		return ip
	}
	prefix, err := addr.WithZone("").Prefix(64)
	if err != nil {
		return ip
	}
	return prefix.String()
}
