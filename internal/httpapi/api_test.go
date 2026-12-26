package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tanialapalelo/lemari/internal/ai"
	"github.com/tanialapalelo/lemari/internal/auth"
	"github.com/tanialapalelo/lemari/internal/testdb"
	"github.com/tanialapalelo/lemari/internal/wardrobe"
)

const code = "kode-untuk-tes"

type fakeAI struct {
	mu    sync.Mutex
	calls int
	fail  bool
	hook  func()
}

func (f *fakeAI) Tag(context.Context, []byte, bool) (ai.Tag, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	return ai.Tag{Name: "Kemeja", Type: "atasan"}, nil
}

func (f *fakeAI) Dress(context.Context, []byte, []ai.Garment) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	if f.hook != nil {
		f.hook()
	}
	if f.fail {
		return nil, errors.New("no")
	}
	return pic(), nil
}

func pic() []byte {
	m := image.NewNRGBA(image.Rect(0, 0, 40, 60))
	for i := range 30 {
		m.Set(i, i, color.NRGBA{10, 90, 60, 255})
	}
	var b bytes.Buffer
	_ = png.Encode(&b, m)
	return b.Bytes()
}

func block(w, h int) []byte {
	m := image.NewNRGBA(image.Rect(0, 0, w, h))
	for i := range w * h {
		m.Set(i%w, i/w, color.NRGBA{200, 40, 40, 255})
	}
	var b bytes.Buffer
	_ = png.Encode(&b, m)
	return b.Bytes()
}

type client struct {
	t      *testing.T
	h      http.Handler
	cookie *http.Cookie
	head   map[string]string
}

func (c *client) do(method, path, kind string, body []byte) *httptest.ResponseRecorder {
	c.t.Helper()
	r := httptest.NewRequest(method, path, bytes.NewReader(body))
	if kind != "" {
		r.Header.Set("Content-Type", kind)
	}
	for k, v := range c.head {
		r.Header.Set(k, v)
	}
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, r)
	for _, k := range w.Result().Cookies() {
		c.cookie = k
	}
	return w
}

func (c *client) want(status int, method, path, body string) string {
	c.t.Helper()
	w := c.do(method, path, "application/json", []byte(body))
	if w.Code != status {
		c.t.Fatalf("%s %s: status %d, want %d: %s", method, path, w.Code, status, w.Body)
	}
	return w.Body.String()
}

func (c *client) add(name, kind string) int64 {
	c.t.Helper()
	w := c.upload(fmt.Sprintf(`{"name":%q,"type":%q,"occasions":["kantor"],"fit":"muat"}`, name, kind), pic())
	if w.Code != http.StatusCreated {
		c.t.Fatalf("add: %d %s", w.Code, w.Body)
	}
	var i wardrobe.Item
	_ = json.Unmarshal(w.Body.Bytes(), &i)
	return i.ID
}

func (c *client) upload(details string, photo []byte) *httptest.ResponseRecorder {
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	_ = m.WriteField("details", details)
	f, _ := m.CreateFormFile("image", "x")
	_, _ = f.Write(photo)
	_ = m.Close()
	return c.do("POST", "/api/items", m.FormDataContentType(), b.Bytes())
}

func setup(t *testing.T, change func(*Deps)) func(email string) *client {
	t.Helper()
	db := testdb.New(t)
	accounts, err := auth.New(db, auth.Options{SignupCode: code})
	if err != nil {
		t.Fatal(err)
	}
	d := Deps{DB: db, Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), Auth: accounts, Wardrobe: wardrobe.New(db, time.Now, wardrobe.Space{PerUser: 1 << 30, Newcomer: 1 << 30, Total: 1 << 30}), Trusted: map[string]bool{"*": true}, TagLimit: wardrobe.Limit{PerUser: 2, Total: 3}, TryOnLimit: wardrobe.Limit{PerUser: 2, Total: 3}}
	if change != nil {
		change(&d)
	}
	h := New(d)
	return func(email string) *client {
		c := &client{t: t, h: h}
		if email != "" {
			c.want(200, "POST", "/api/auth/signup", fmt.Sprintf(`{"email":%q,"password":"kata-sandi-tes","code":%q}`, email, code))
		}
		return c
	}
}

func TestAccounts(t *testing.T) {
	as := setup(t, nil)
	c := as("")
	c.want(403, "POST", "/api/auth/signup", `{"email":"a@example.com","password":"kata-sandi-tes","code":"salah"}`)
	c.want(400, "POST", "/api/auth/signup", `{"email":"a@example.com","password":"pendek","code":"`+code+`"}`)
	c = as("a@example.com")
	if !c.cookie.HttpOnly || !c.cookie.Secure || c.cookie.SameSite != http.SameSiteLaxMode {
		t.Errorf("weak cookie: %+v", c.cookie)
	}
	c.want(200, "GET", "/api/items", "")
	if got := as("").want(200, "GET", "/api/auth/session", ""); strings.Contains(got, `"ended":true`) {
		t.Errorf("a first visit is not an ended login: %s", got)
	}
	old := *c.cookie
	if w := c.do("POST", "/api/auth/logout", "", nil); w.Code != 204 || w.Header().Get("Clear-Site-Data") != "" {
		t.Errorf("logging out: %d, waits for the cache: %q", w.Code, w.Header().Get("Clear-Site-Data"))
	}
	if w := c.do("POST", "/api/auth/forget", "", nil); w.Code != 204 || w.Header().Get("Clear-Site-Data") != `"cache"` {
		t.Errorf("the photos stay in the browser: %d %v", w.Code, w.Header())
	}
	c.cookie = &old
	c.want(401, "GET", "/api/items", "") // the old cookie is dead on the server too
	c.want(401, "POST", "/api/auth/login", `{"email":"a@example.com","password":"bukan-ini-ya"}`)
	c.want(200, "POST", "/api/auth/login", `{"email":" A@example.com ","password":"kata-sandi-tes"}`)
	for range 8 {
		c.do("POST", "/api/auth/login", "", []byte(`{"email":"a@example.com","password":"tebak-tebak"}`))
	}
	c.want(429, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-tes"}`)
}

func TestChangingThePassword(t *testing.T) {
	as := setup(t, nil)
	laptop, other := as("a@example.com"), as("b@example.com")
	phone := as("")
	phone.want(200, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-tes"}`)
	change := func(status int, old, new string) string {
		t.Helper()
		return laptop.want(status, "PUT", "/api/password", fmt.Sprintf(`{"old":%q,"new":%q}`, old, new))
	}
	change(403, "bukan-ini-ya", "kata-sandi-baru")
	change(400, "kata-sandi-tes", "pendek")
	change(400, "kata-sandi-tes", strings.Repeat("a", 129))
	change(400, "kata-sandi-tes", "kata-sandi-tes")
	phone.want(200, "GET", "/api/items", "") // a refused change logs nobody out

	stolen := *laptop.cookie
	change(204, "kata-sandi-tes", "kata-sandi-baru")
	laptop.want(200, "GET", "/api/items", "")
	other.want(200, "GET", "/api/items", "")
	phone.want(401, "GET", "/api/items", "")
	if laptop.cookie.Value == stolen.Value || !laptop.cookie.HttpOnly || !laptop.cookie.Secure {
		t.Errorf("the login was not replaced by a safe one: %+v", laptop.cookie)
	}
	phone.cookie = &stolen
	phone.want(401, "GET", "/api/items", "")
	phone.want(401, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-tes"}`)
	phone.want(200, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-baru"}`)
	other.want(200, "POST", "/api/auth/login", `{"email":"b@example.com","password":"kata-sandi-tes"}`)

	for range 8 {
		laptop.do("PUT", "/api/password", "", []byte(`{"old":"tebak-tebak","new":"kata-sandi-lain"}`))
	}
	change(429, "kata-sandi-baru", "kata-sandi-lain") // guessing with a stolen login stops here
}

func TestResettingAForgottenPassword(t *testing.T) {
	var accounts *auth.Service
	as := setup(t, func(d *Deps) { accounts = d.Auth })
	a, b := as("a@example.com"), as("b@example.com")
	if _, err := accounts.ResetPassword(context.Background(), "nobody@example.com"); err == nil {
		t.Error("an unknown email must be an error")
	}
	password, err := accounts.ResetPassword(context.Background(), " A@example.com")
	if err != nil || len(password) < 20 {
		t.Fatalf("password %q, err %v", password, err)
	}
	if got := a.want(200, "GET", "/api/auth/session", ""); !strings.Contains(got, `"ended":true`) {
		t.Errorf("the page is not told to clear its photos: %s", got)
	}
	a.want(401, "GET", "/api/items", "")
	a.want(401, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-tes"}`)
	a.want(200, "POST", "/api/auth/login", fmt.Sprintf(`{"email":"a@example.com","password":%q}`, password))
	b.want(200, "GET", "/api/items", "")
}

func TestReplacingAPhoto(t *testing.T) {
	as := setup(t, func(d *Deps) { d.Fitter = &fakeAI{}; d.TryOnLimit = wardrobe.Limit{PerUser: 9, Total: 9} })
	a, b := as("a@example.com"), as("b@example.com")
	id, other := a.add("Kemeja", "atasan"), a.add("Rok", "bawahan")
	image := fmt.Sprintf("/api/items/%d/image", id)
	a.want(204, "PUT", "/api/outfits/2026-01-06", fmt.Sprintf(`{"items":[%d]}`, id))
	a.do("PUT", "/api/body", "image/png", pic())
	try := func(piece int64) string {
		return a.want(200, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, piece))
	}
	old, kept := try(id), try(other)
	before := a.want(200, "GET", image, "")

	m := block(20, 90)
	if w := b.do("PUT", image, "image/png", m); w.Code != 404 {
		t.Errorf("another account replaced the photo: %d", w.Code)
	}
	if w := a.do("PUT", image, "image/png", []byte("<script>")); w.Code != 400 {
		t.Errorf("not a picture: %d", w.Code)
	}
	if got := a.want(200, "GET", image, ""); got != before {
		t.Error("a refused photo changed the old one")
	}
	w := a.do("PUT", image, "image/png", m)
	var i wardrobe.Item
	if _ = json.Unmarshal(w.Body.Bytes(), &i); w.Code != 200 || i.Photo != 1 || i.Width != 20 || i.Height != 90 || i.Name != "Kemeja" {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if a.want(200, "GET", image, "") == before {
		t.Error("still the old photo")
	}
	if got := a.want(200, "GET", january, ""); !strings.Contains(got, fmt.Sprintf(`"items":[%d]`, id)) {
		t.Errorf("the outfit is gone: %s", got)
	}
	if try(id) == old || try(other) != kept {
		t.Error("only the try-ons with the old photo should be drawn again")
	}

	a.want(204, "POST", "/api/samples", "")
	var all []wardrobe.Item
	_ = json.Unmarshal([]byte(a.want(200, "GET", "/api/items", "")), &all)
	if w := a.do("PUT", fmt.Sprintf("/api/items/%d/image", all[len(all)-1].ID), "image/png", m); w.Code != 404 {
		t.Errorf("an example got another photo: %d", w.Code)
	}
}

// A login that checked the old password just before it was changed must not
// outlive the change. The open transaction holds that moment still.
func TestALoginDuringAPasswordChange(t *testing.T) {
	var db *pgxpool.Pool
	as := setup(t, func(d *Deps) { db = d.DB.(*pgxpool.Pool) })
	as("a@example.com")
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(t.Context(), `UPDATE users SET password_hash = 'another'`); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(t.Context(), `DELETE FROM sessions`); err != nil {
		t.Fatal(err)
	}
	answer := make(chan int, 1)
	go func() {
		answer <- as("").do("POST", "/api/auth/login", "", []byte(`{"email":"a@example.com","password":"kata-sandi-tes"}`)).Code
	}()
	waitForLock(t, db, answer)
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := <-answer; got != 401 {
		t.Errorf("logged in with the old password: %d", got)
	}
	var n int
	if err := db.QueryRow(t.Context(), `SELECT count(*) FROM sessions`).Scan(&n); err != nil || n != 0 {
		t.Errorf("%d logins left, err %v", n, err)
	}
}

// Of two changes at once only one can win, and only its login stays.
func TestTwoPasswordChangesAtOnce(t *testing.T) {
	as := setup(t, nil)
	a := as("a@example.com")
	b := &client{t: t, h: a.h, cookie: a.cookie}
	codes := make([]int, 2)
	var wg sync.WaitGroup
	for i, c := range []*client{a, b} {
		wg.Go(func() {
			codes[i] = c.do("PUT", "/api/password", "", fmt.Appendf(nil, `{"old":"kata-sandi-tes","new":"kata-sandi-%d-baru"}`, i)).Code
		})
	}
	wg.Wait()
	if (codes[0] == 204) == (codes[1] == 204) {
		t.Errorf("exactly one change should win: %v", codes)
	}
}

func TestSignupClosedWithoutACode(t *testing.T) {
	db := testdb.New(t)
	s, err := auth.New(db, auth.Options{})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SignUp(context.Background(), "a@example.com", "kata-sandi-tes", "", "1"); !errors.Is(err, auth.ErrWrongCode) {
		t.Fatalf("err = %v", err)
	}
}

// Every route that is not explicitly public must refuse a visitor.
func TestEveryRouteNeedsALogin(t *testing.T) {
	c := setup(t, nil)("")
	for _, r := range []string{
		"GET /api/items", "POST /api/items", "PUT /api/items/1", "DELETE /api/items/1", "GET /api/items/1/image", "PUT /api/items/1/image",
		"POST /api/samples", "DELETE /api/samples", "POST /api/tag", "GET /api/outfits", "PUT /api/outfits/2026-12-25", "PUT /api/week", "PUT /api/days/2026-12-25",
		"GET /api/body", "PUT /api/body", "DELETE /api/body", "POST /api/tryon", "GET /api/tryon/1/image", "PUT /api/password", "POST /api/account/delete", "GET /api/anything",
	} {
		method, path, _ := strings.Cut(r, " ")
		c.want(401, method, path, "")
	}
}

func TestOneUserNeverReachesAnother(t *testing.T) {
	as := setup(t, func(d *Deps) { d.Fitter = &fakeAI{} })
	a, b := as("a@example.com"), as("b@example.com")
	id := a.add("Kemeja", "atasan")
	mine := b.add("Rok", "bawahan")
	item := fmt.Sprintf("/api/items/%d", id)
	b.want(404, "GET", item+"/image", "")
	b.want(404, "DELETE", item, "")
	b.want(404, "PUT", item, `{"name":"x","type":"atasan","color":"","occasions":[],"fit":"muat"}`)
	b.want(404, "PUT", "/api/outfits/2026-01-05", fmt.Sprintf(`{"items":[%d,%d]}`, mine, id))
	a.want(204, "PUT", "/api/outfits/2026-01-06", fmt.Sprintf(`{"items":[%d]}`, id))
	if got := b.want(200, "GET", january, ""); got != nothing {
		t.Errorf("a refused plan must leave nothing behind: %s", got)
	}
	a.do("PUT", "/api/body", "image/png", pic())
	b.do("PUT", "/api/body", "image/png", pic())
	b.want(404, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, id))
	var made struct{ ID int64 }
	_ = json.Unmarshal([]byte(a.want(200, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, id))), &made)
	b.want(404, "GET", fmt.Sprintf("/api/tryon/%d/image", made.ID), "")
	a.want(200, "GET", fmt.Sprintf("/api/tryon/%d/image", made.ID), "")
}

func TestOwnOccasions(t *testing.T) {
	as := setup(t, nil)
	a, b := as("a@example.com"), as("b@example.com")
	top, skirt := a.add("Kaus", "atasan"), a.add("Rok", "bawahan")
	theirs := b.add("Jaket", "luaran")
	set := func(want int, name string, ids ...int64) {
		t.Helper()
		in, _ := json.Marshal(map[string]any{"name": name, "items": ids})
		a.want(want, "PUT", "/api/occasions", string(in))
	}
	has := func(n int, name string) {
		t.Helper()
		if got := strings.Count(a.want(200, "GET", "/api/items", ""), `"`+name+`"`); got != n {
			t.Errorf("%d clothes suit %q, want %d", got, name, n)
		}
	}
	set(204, " Olahraga ", top, skirt, theirs)
	has(2, "olahraga")
	if got := b.want(200, "GET", "/api/items", ""); strings.Contains(got, "olahraga") {
		t.Errorf("another user's clothes changed: %s", got)
	}
	set(204, "olahraga", skirt)
	has(1, "olahraga")
	has(2, "kantor")
	set(204, "olahraga")
	has(0, "olahraga")

	set(400, "", top)
	set(400, "Semua", top)
	set(400, strings.Repeat("a", 25), top)
	set(400, "a\u202eb", top)
	for n := range 11 {
		set(204, fmt.Sprintf("acara %d", n), top)
	}
	set(400, "satu lagi", top)
	set(204, "acara 3", top, skirt)
	edit := `{"name":"Rok","type":"bawahan","color":"","occasions":[%q],"fit":"muat"}`
	a.want(400, "PUT", fmt.Sprintf("/api/items/%d", skirt), fmt.Sprintf(edit, "satu lagi"))
	if w := a.upload(`{"name":"Topi","type":"luaran","occasions":["satu lagi"],"fit":"muat"}`, pic()); w.Code != 400 {
		t.Errorf("a new garment passed the limit of occasions: %d", w.Code)
	}
	a.want(204, "PUT", fmt.Sprintf("/api/items/%d", skirt), fmt.Sprintf(edit, "acara 4"))
}

const (
	january = "/api/outfits?from=2026-01-01&to=2026-01-31"
	nothing = `{"first":"","days":[],"usual":["kantor","kantor","kantor","kantor","kantor","santai","santai"],"notes":[]}` + "\n"
)

func TestOutfitsByDate(t *testing.T) {
	c := setup(t, nil)("a@example.com")
	top, skirt := c.add("Kemeja", "atasan"), c.add("Rok", "bawahan")
	is := func(want string) {
		t.Helper()
		want = strings.TrimSuffix(want, "}") + `,"usual":["kantor","kantor","kantor","kantor","kantor","santai","santai"],"notes":[]}`
		if got := strings.TrimSpace(c.want(200, "GET", january, "")); got != want {
			t.Errorf("outfits = %s, want %s", got, want)
		}
	}
	c.want(204, "PUT", "/api/outfits/2025-03-03", fmt.Sprintf(`{"items":[%d]}`, top)) // long ago, and still there
	c.want(204, "PUT", "/api/outfits/2026-01-05", fmt.Sprintf(`{"items":[%d]}`, top))
	c.want(204, "PUT", "/api/outfits/2026-01-05", fmt.Sprintf(`{"items":[%d,%d,%d]}`, skirt, top, top))
	c.want(204, "PUT", "/api/outfits/2026-01-12", fmt.Sprintf(`{"items":[%d]}`, skirt))
	is(fmt.Sprintf(`{"first":"2025-03-03","days":[{"day":"2026-01-05","items":[%d,%d],"gone":[],"occasion":null},{"day":"2026-01-12","items":[%d],"gone":[],"occasion":null}]}`, top, skirt, skirt))

	// A deleted garment leaves its last name behind.
	c.want(204, "PUT", fmt.Sprintf("/api/items/%d", skirt), `{"name":"Rok lama","type":"bawahan","color":"","occasions":[],"fit":"muat"}`)
	c.want(204, "DELETE", fmt.Sprintf("/api/items/%d", skirt), "")
	is(fmt.Sprintf(`{"first":"2025-03-03","days":[{"day":"2026-01-05","items":[%d],"gone":["Rok lama"],"occasion":null},{"day":"2026-01-12","items":[],"gone":["Rok lama"],"occasion":null}]}`, top))
	c.want(204, "PUT", "/api/outfits/2026-01-12", fmt.Sprintf(`{"items":[%d],"keepGone":true}`, top))
	is(fmt.Sprintf(`{"first":"2025-03-03","days":[{"day":"2026-01-05","items":[%d],"gone":["Rok lama"],"occasion":null},{"day":"2026-01-12","items":[%d],"gone":["Rok lama"],"occasion":null}]}`, top, top))
	c.want(204, "PUT", "/api/outfits/2026-01-12", `{"items":[]}`)
	c.want(204, "PUT", "/api/outfits/2026-01-05", fmt.Sprintf(`{"items":[%d]}`, top))
	is(fmt.Sprintf(`{"first":"2025-03-03","days":[{"day":"2026-01-05","items":[%d],"gone":[],"occasion":null}]}`, top))

	// Two bags and four pieces of jewellery fit in, but not the whole wardrobe.
	var many []string
	for n := range wardrobe.MaxOutfit + 1 {
		many = append(many, strconv.FormatInt(c.add(fmt.Sprintf("Cincin %d", n), "perhiasan"), 10))
	}
	c.want(400, "PUT", "/api/outfits/2026-01-20", `{"items":[`+strings.Join(many, ",")+`]}`)
	c.want(204, "PUT", "/api/outfits/2026-01-20", `{"items":[`+strings.Join(many[1:], ",")+`]}`)
	c.want(400, "POST", "/api/favourites", `{"items":[`+strings.Join(many, ",")+`]}`)

	for _, bad := range []string{"0", "2026-02-30", "2026-1-5", "x"} {
		c.want(404, "PUT", "/api/outfits/"+bad, `{"items":[]}`)
	}
	c.want(400, "PUT", "/api/outfits/2019-12-31", `{"items":[]}`)
	c.want(400, "PUT", "/api/outfits/"+time.Now().AddDate(0, 0, 80).Format(time.DateOnly), `{"items":[]}`)
	c.want(204, "PUT", "/api/outfits/"+time.Now().AddDate(0, 0, 60).Format(time.DateOnly), `{"items":[]}`)
	for _, bad := range []string{"", "?from=2026-01-01", "?from=x&to=y", "?from=2026-02-01&to=2026-01-01", "?from=2025-01-01&to=2026-01-01"} {
		c.want(400, "GET", "/api/outfits"+bad, "")
	}
}

func TestUsualWeek(t *testing.T) {
	as := setup(t, nil)
	c, other := as("a@example.com"), as("b@example.com")
	top := c.add("Kemeja", "atasan")
	has := func(c *client, want string) {
		t.Helper()
		if got := c.want(200, "GET", january, ""); !strings.Contains(got, want) {
			t.Errorf("outfits = %s, want it to contain %s", got, want)
		}
	}
	has(c, `"days":[],"usual":["kantor","kantor","kantor","kantor","kantor","santai","santai"]`)
	c.want(204, "PUT", "/api/week", `{"days":["kantor","kantor"," WFH ","kantor","","santai","-"]}`)
	has(c, `"usual":["kantor","kantor","wfh","kantor","","santai","-"]`)
	has(other, `"usual":["kantor","kantor","kantor","kantor","kantor","santai","santai"]`)
	for _, bad := range []string{`{}`, `{"days":["kantor"]}`, `{"days":["a","a","a","a","a","a","semua"]}`, `{"days":["a","a","a","a","a","a","a\u0000"]}`} {
		c.want(400, "PUT", "/api/week", bad)
	}

	// One date can be different, with or without an outfit.
	c.want(204, "PUT", "/api/days/2026-01-10", `{"occasion":"santai"}`)
	c.want(204, "PUT", "/api/days/2026-01-10", `{"occasion":"Kondangan"}`)
	c.want(204, "PUT", "/api/outfits/2026-01-12", fmt.Sprintf(`{"items":[%d],"occasion":"kantor"}`, top))
	has(c, fmt.Sprintf(`"first":"2026-01-12","days":[{"day":"2026-01-10","items":[],"gone":[],"occasion":"kondangan"},{"day":"2026-01-12","items":[%d],"gone":[],"occasion":"kantor"}]`, top))
	has(other, `"days":[]`)
	// Only the day's purpose: an outfit saved elsewhere meanwhile stays.
	c.want(409, "PUT", "/api/days/2026-01-12", `{"occasion":"santai"}`)
	c.want(409, "PUT", "/api/days/2026-01-12", `{}`)
	has(c, fmt.Sprintf(`"items":[%d],"gone":[],"occasion":"kantor"`, top))
	other.want(204, "PUT", "/api/days/2026-01-12", `{"occasion":"santai"}`)
	c.want(400, "PUT", "/api/days/2026-01-13", `{"occasion":"semua"}`)
	c.want(400, "PUT", "/api/days/2019-01-13", `{}`)
	c.want(404, "PUT", "/api/days/x", `{}`)
	c.want(400, "PUT", "/api/outfits/2026-01-12", `{"items":[],"occasion":"semua"}`)
	c.want(404, "PUT", "/api/outfits/2026-01-12", `{"items":[999999],"occasion":"santai"}`)
	has(c, `"occasion":"kantor"`) // a refused outfit changes nothing
	c.want(204, "PUT", "/api/outfits/2026-01-12", `{"items":[],"occasion":"-"}`)
	c.want(204, "PUT", "/api/days/2026-01-10", `{"occasion":null}`)
	has(c, `"days":[{"day":"2026-01-12","items":[],"gone":[],"occasion":"-"}]`)
	c.want(400, "PUT", "/api/occasions", `{"name":"-","items":[]}`)
}

func TestItems(t *testing.T) {
	c := setup(t, nil)("a@example.com")
	id := c.add("  Kemeja <b>putih</b> ", "atasan")
	c.want(204, "PUT", fmt.Sprintf("/api/items/%d", id), `{"name":"Kemeja putih","type":"atasan","color":"putih","occasions":["santai"," Olah  Raga","olah raga"],"fit":"sempit"}`)
	if got := c.want(200, "GET", "/api/items", ""); !strings.Contains(got, `"occasions":["santai","olah raga"],"fit":"sempit"`) {
		t.Errorf("items = %s", got)
	}
	c.want(204, "DELETE", fmt.Sprintf("/api/items/%d", id), "")
	for _, bad := range []string{`{"name":"","type":"atasan","fit":"muat"}`, `{"name":"x","type":"payung","fit":"muat"}`, `{"name":"x","type":"atasan","fit":"?"}`, `{"name":"a\u0000b","type":"atasan","fit":"muat"}`, `{`} {
		if w := c.upload(bad, pic()); w.Code != 400 {
			t.Errorf("%s: status %d", bad, w.Code)
		}
	}
	if w := c.upload(`{"name":"x","type":"atasan","fit":"muat"}`, []byte("<script>")); w.Code != 400 {
		t.Errorf("a script was accepted as a photo: %d", w.Code)
	}
	if w := c.upload(`{"name":"x","type":"atasan","fit":"muat"}`, make([]byte, maxPhoto+1)); w.Code != 413 {
		t.Errorf("too large: %d", w.Code)
	}
}

func TestSamplesForMen(t *testing.T) {
	c := setup(t, nil)("m@example.com")
	c.want(204, "POST", "/api/samples?set=pria", "")
	c.want(204, "POST", "/api/samples", "") // one set at a time
	got := c.want(200, "GET", "/api/items", "")
	if n := strings.Count(got, `"sample":true`); n != 18 {
		t.Errorf("%d samples", n)
	}
	if strings.Contains(got, `"type":"terusan"`) || !strings.Contains(got, "Jas abu tua") {
		t.Errorf("not the clothes for men: %s", got)
	}
}

func TestSamples(t *testing.T) {
	c := setup(t, nil)("a@example.com")
	own := c.add("Milik sendiri", "atasan")
	c.want(204, "POST", "/api/samples", "")
	c.want(204, "POST", "/api/samples", "") // twice adds nothing
	if n := strings.Count(c.want(200, "GET", "/api/items", ""), `"sample":true`); n != 18 {
		t.Errorf("%d samples", n)
	}
	var items []struct{ ID int64 }
	_ = json.Unmarshal([]byte(c.want(200, "GET", "/api/items", "")), &items)
	c.want(204, "PUT", "/api/outfits/2026-01-05", fmt.Sprintf(`{"items":[%d,%d]}`, own, items[1].ID))
	c.want(204, "PUT", "/api/outfits/2026-01-06", fmt.Sprintf(`{"items":[%d],"occasion":"kantor"}`, items[2].ID))
	c.want(204, "DELETE", "/api/samples", "")
	if got := c.want(200, "GET", january, ""); !strings.Contains(got, fmt.Sprintf(`"days":[{"day":"2026-01-05","items":[%d],"gone":[],"occasion":null}],`, own)) {
		t.Errorf("samples stay in the outfits: %s", got)
	}
	c.want(200, "GET", fmt.Sprintf("/api/items/%d/image", own), "")
	if got := c.want(200, "GET", "/api/items", ""); strings.Contains(got, `"sample":true`) || !strings.Contains(got, "Milik sendiri") {
		t.Errorf("items = %s", got)
	}
}

func TestAnOutfitWithEveryAccessory(t *testing.T) {
	c := setup(t, nil)("a@example.com")
	ids := []int64{}
	for _, kind := range wardrobe.Types {
		if kind != "terusan" {
			ids = append(ids, c.add(kind, kind))
		}
	}
	in, _ := json.Marshal(map[string]any{"items": ids})
	c.want(204, "PUT", "/api/outfits/2026-01-05", string(in))
	list, _ := json.Marshal(ids)
	if got := c.want(200, "GET", january, ""); !strings.Contains(got, `"items":`+string(list)) {
		t.Errorf("outfits = %s, want items %s", got, list)
	}
}

func TestTryOn_CostsOnlyWhenItMust(t *testing.T) {
	f := &fakeAI{}
	c := setup(t, func(d *Deps) { d.Fitter = f })("a@example.com")
	x, y := c.add("Kemeja", "atasan"), c.add("Rok", "bawahan")
	ask := func(ids ...int64) string { b, _ := json.Marshal(map[string]any{"items": ids}); return string(b) }
	c.want(204, "GET", "/api/body", "")
	c.want(409, "POST", "/api/tryon", ask(x))
	c.do("PUT", "/api/body", "image/png", pic())
	first := c.want(200, "POST", "/api/tryon", ask(x, y))
	if again := c.want(200, "POST", "/api/tryon", ask(y, x)); again != first || f.calls != 1 {
		t.Errorf("the same outfit was paid for twice (%d calls)", f.calls)
	}
	c.want(200, "POST", "/api/tryon", ask(x))
	c.want(429, "POST", "/api/tryon", ask(y))
	if f.calls != 2 {
		t.Errorf("%d calls passed a limit of 2", f.calls)
	}
	var made struct{ ID int64 }
	_ = json.Unmarshal([]byte(first), &made)
	path := fmt.Sprintf("/api/tryon/%d/image", made.ID)
	if w := c.do("GET", path, "", nil); w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("%d %v", w.Code, w.Header())
	}
	c.want(204, "DELETE", "/api/body", "")
	c.want(404, "GET", path, "") // pictures of a person go with the photo
}

func TestTryOn_PhotoDeletedMeanwhile(t *testing.T) {
	f := &fakeAI{}
	c := setup(t, func(d *Deps) { d.Fitter = f })("a@example.com")
	x := c.add("Kemeja", "atasan")
	c.do("PUT", "/api/body", "image/png", pic())
	f.hook = func() { c.do("DELETE", "/api/body", "", nil) }
	c.want(404, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, x))
}

// The picture shows clothes that are not there any more, so it is not kept.
func TestTryOn_ClothesChangedMeanwhile(t *testing.T) {
	for _, method := range []string{"PUT", "DELETE"} {
		t.Run(method, func(t *testing.T) {
			f := &fakeAI{}
			var db *pgxpool.Pool
			c := setup(t, func(d *Deps) { d.Fitter = f; db = d.DB.(*pgxpool.Pool) })("a@example.com")
			x := c.add("Kemeja", "atasan")
			c.do("PUT", "/api/body", "image/png", pic())
			path := map[string]string{"PUT": fmt.Sprintf("/api/items/%d/image", x), "DELETE": fmt.Sprintf("/api/items/%d", x)}[method]
			f.hook = func() {
				if w := c.do(method, path, "image/png", pic()); w.Code >= 300 {
					t.Errorf("%s: %d %s", method, w.Code, w.Body)
				}
			}
			c.want(404, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, x))
			var n int
			if err := db.QueryRow(t.Context(), `SELECT count(*) FROM tryons`).Scan(&n); err != nil || n != 0 {
				t.Errorf("%d pictures kept, err %v", n, err)
			}
		})
	}
}

// Deleting a garment takes the user's row first and then the try-ons. A new
// body photo has to take them in the same order, or the two block each other.
func TestNewBodyPhotoWhileAGarmentIsDeleted(t *testing.T) {
	var db *pgxpool.Pool
	c := setup(t, func(d *Deps) { d.Fitter = &fakeAI{}; db = d.DB.(*pgxpool.Pool) })("a@example.com")
	x := c.add("Kemeja", "atasan")
	c.do("PUT", "/api/body", "image/png", pic())
	c.want(200, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, x))
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(t.Context(), `SELECT 1 FROM users FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	answer := make(chan int, 1)
	go func() { answer <- c.do("PUT", "/api/body", "image/png", pic()).Code }()
	waitForLock(t, db, answer)
	if _, err := tx.Exec(t.Context(), `DELETE FROM tryons`); err != nil {
		t.Fatalf("blocked each other: %v", err)
	}
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := <-answer; got != 204 {
		t.Errorf("new body photo: %d", got)
	}
}

// waitForLock returns once a request waits for another transaction, or has answered.
func waitForLock(t *testing.T, db *pgxpool.Pool, answer chan int) {
	t.Helper()
	for range 200 {
		var waiting bool
		if err := db.QueryRow(t.Context(), `SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock')`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting || len(answer) > 0 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestTag_LimitHoldsUnderParallelCalls(t *testing.T) {
	f := &fakeAI{}
	c := setup(t, func(d *Deps) { d.Tagger = f })("a@example.com")
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			(&client{t: t, h: c.h, cookie: c.cookie}).do("POST", "/api/tag", "image/png", pic())
		})
	}
	wg.Wait()
	if f.calls != 2 {
		t.Errorf("%d paid calls, limit is 2", f.calls)
	}
}

func TestOffWithoutKeys(t *testing.T) {
	c := setup(t, nil)("a@example.com")
	c.want(503, "POST", "/api/tag", "")
	c.want(503, "POST", "/api/tryon", `{"items":[1]}`)
}

func TestOtherSitesCannotWrite(t *testing.T) {
	c := setup(t, nil)("a@example.com")
	for _, head := range []map[string]string{
		{"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"}, {"Origin": "https://jahat.example"},
	} {
		c.head = head
		c.want(403, "DELETE", "/api/samples", "")
	}
	c.head = map[string]string{"Sec-Fetch-Site": "same-origin"}
	c.want(204, "DELETE", "/api/samples", "")
}

func TestSecurityHeaders(t *testing.T) {
	c := setup(t, nil)("")
	h := c.do("GET", "/", "", nil).Header()
	for _, k := range []string{"Content-Security-Policy", "X-Frame-Options", "Referrer-Policy", "Cross-Origin-Resource-Policy"} {
		if h.Get(k) == "" {
			t.Errorf("no %s", k)
		}
	}
	if p := h.Get("Content-Security-Policy"); strings.Contains(p, "unsafe-inline") || strings.Contains(p, "'unsafe-eval'") {
		t.Errorf("CSP is too loose: %s", p)
	}
}

func TestTag_AllAccountsShareOneLimit(t *testing.T) {
	f := &fakeAI{}
	login := setup(t, func(d *Deps) { d.Tagger = f })
	for i := range 3 {
		c := login(fmt.Sprintf("u%d@example.com", i))
		for range 2 {
			c.do("POST", "/api/tag", "image/png", pic())
		}
	}
	if f.calls != 3 {
		t.Errorf("%d paid calls, the total limit is 3", f.calls)
	}
}

func TestTryOn_KeepsAPaidPictureWhenThePageCloses(t *testing.T) {
	f := &fakeAI{}
	c := setup(t, func(d *Deps) { d.Fitter = f })("a@example.com")
	x := c.add("Kemeja", "atasan")
	c.do("PUT", "/api/body", "image/png", pic())
	body := fmt.Sprintf(`{"items":[%d]}`, x)
	ctx, cancel := context.WithCancel(t.Context())
	f.hook = cancel
	r := httptest.NewRequestWithContext(ctx, "POST", "/api/tryon", strings.NewReader(body))
	r.AddCookie(c.cookie)
	c.h.ServeHTTP(httptest.NewRecorder(), r)
	c.want(200, "POST", "/api/tryon", body)
	if f.calls != 1 {
		t.Errorf("paid %d times", f.calls)
	}
}

func TestTryOn_GoesWithTheGarment(t *testing.T) {
	c := setup(t, func(d *Deps) { d.Fitter = &fakeAI{} })("a@example.com")
	c.do("PUT", "/api/body", "image/png", pic())
	c.want(204, "POST", "/api/samples", "")
	var items []wardrobe.Item
	_ = json.Unmarshal([]byte(c.want(200, "GET", "/api/items", "")), &items)
	own := c.add("Kemeja", "atasan")
	for _, step := range []struct {
		id  int64
		del string
	}{{own, fmt.Sprintf("/api/items/%d", own)}, {items[0].ID, "/api/samples"}} {
		var made struct{ ID int64 }
		_ = json.Unmarshal([]byte(c.want(200, "POST", "/api/tryon", fmt.Sprintf(`{"items":[%d]}`, step.id))), &made)
		path := fmt.Sprintf("/api/tryon/%d/image", made.ID)
		c.want(200, "GET", path, "")
		c.want(204, "DELETE", step.del, "")
		c.want(404, "GET", path, "")
	}
}

func TestLogin_AStrangerCannotLockTheOwnerOut(t *testing.T) {
	login := setup(t, func(d *Deps) { d.TrustProxy = true })
	login("a@example.com")
	from := func(ip string) *client { c := login(""); c.head = map[string]string{"X-Forwarded-For": ip}; return c }
	stranger := from("203.0.113.9")
	for i := range 30 {
		want := 401
		if i >= 8 {
			want = 429
		}
		stranger.want(want, "POST", "/api/auth/login", `{"email":"a@example.com","password":"salah-salah"}`)
	}
	from("198.51.100.7").want(200, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-tes"}`)
}

func TestLogin_OddEmails(t *testing.T) {
	c := setup(t, nil)("")
	c.want(401, "POST", "/api/auth/login", `{"email":"a\u0000@example.com","password":"kata-sandi-tes"}`)
	c.want(401, "POST", "/api/auth/login", fmt.Sprintf(`{"email":"%s@example.com","password":"kata-sandi-tes"}`, strings.Repeat("a", 5000)))
}

func TestClientIP(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "192.0.2.1:99"
	r.Header.Set("X-Forwarded-For", "10.0.0.1, 2001:db8:1:2:3:4:5:6")
	if got := clientIP(r, true); got != "2001:db8:1:2::/64" {
		t.Error(got)
	}
	if got := clientIP(r, false); got != "192.0.2.1" {
		t.Error(got)
	}
}
