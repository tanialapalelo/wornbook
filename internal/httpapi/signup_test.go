package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/tanialapalelo/lemari/internal/auth"
	"github.com/tanialapalelo/lemari/internal/testdb"
	"github.com/tanialapalelo/lemari/internal/wardrobe"
)

type letter struct{ to, subject, text string }

type mailbox chan letter

func (m mailbox) Send(_ context.Context, to, subject, text string) error {
	m <- letter{to, subject, text}
	return nil
}

func (m mailbox) next(t *testing.T) letter {
	t.Helper()
	select {
	case l := <-m:
		return l
	case <-time.After(5 * time.Second):
		t.Fatal("no email came")
		return letter{}
	}
}

func (m mailbox) empty(t *testing.T) {
	t.Helper()
	select {
	case l := <-m:
		t.Fatalf("an email to %s", l.to)
	case <-time.After(200 * time.Millisecond):
	}
}

type clock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *clock) Now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.now }
func (c *clock) add(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

type site struct {
	db    *pgxpool.Pool
	mail  mailbox
	clock *clock
	h     http.Handler
}

func open(t *testing.T, options func(*auth.Options), change func(*Deps)) *site {
	t.Helper()
	s := &site{db: testdb.New(t), mail: make(mailbox, 50), clock: &clock{now: time.Now()}}
	o := auth.Options{Open: true, MaxAccounts: 3, Mail: s.mail, MailTotal: 20, Address: "https://wornbook.test/", Now: s.clock.Now}
	if options != nil {
		options(&o)
	}
	accounts, err := auth.New(s.db, o)
	if err != nil {
		t.Fatal(err)
	}
	d := Deps{
		DB: s.db, Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), Auth: accounts, TrustProxy: true,
		Wardrobe: wardrobe.New(s.db, time.Now, wardrobe.Space{PerUser: 1 << 30, Newcomer: 1 << 30, Total: 1 << 30}),
	}
	if change != nil {
		change(&d)
	}
	s.h = New(d)
	return s
}

var visitors atomic.Int64

// visitor is somebody with an address of their own.
func (s *site) visitor(t *testing.T) *client {
	n := visitors.Add(1)
	return &client{t: t, h: s.h, head: map[string]string{"X-Forwarded-For": fmt.Sprintf("10.0.%d.%d", n/250, n%250+1)}}
}

func (c *client) solve() (puzzle, answer string) {
	c.t.Helper()
	var p struct {
		Puzzle string
		Bits   int
	}
	_ = json.Unmarshal([]byte(c.want(200, "GET", "/api/auth/puzzle", "")), &p)
	for n := 0; ; n++ {
		if sum := sha256.Sum256([]byte(p.Puzzle + "." + strconv.Itoa(n))); sum[0] == 0 && sum[1] == 0 && sum[2]>>(24-p.Bits) == 0 {
			return p.Puzzle, strconv.Itoa(n)
		}
	}
}

func (c *client) ask(status int, email string) string {
	c.t.Helper()
	puzzle, answer := c.solve()
	return c.want(status, "POST", "/api/auth/link", fmt.Sprintf(`{"email":%q,"puzzle":%q,"answer":%q}`, email, puzzle, answer))
}

var link = regexp.MustCompile(`https://wornbook\.test/#kunci=([\w-]{43})\n`)

func (l letter) token(t *testing.T) string {
	t.Helper()
	m := link.FindStringSubmatch(l.text)
	if m == nil {
		t.Fatalf("no link in %q", l.text)
	}
	return m[1]
}

func (c *client) choose(status int, token, password string) string {
	c.t.Helper()
	return c.want(status, "POST", "/api/auth/password", fmt.Sprintf(`{"token":%q,"password":%q}`, token, password))
}

func (s *site) join(t *testing.T, email string) *client {
	t.Helper()
	c := s.visitor(t)
	c.ask(204, email)
	c.choose(200, s.mail.next(t).token(t), "kata-sandi-tes")
	return c
}

func (s *site) count(t *testing.T, query string) (n int) {
	t.Helper()
	if err := s.db.QueryRow(context.Background(), query).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestOpenSignup(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	c := s.visitor(t)
	if got := c.want(200, "GET", "/api/auth/session", ""); !strings.Contains(got, `"signup":"open"`) || !strings.Contains(got, `"mail":true`) {
		t.Errorf("session: %s", got)
	}
	c.ask(204, " Baru@Example.com ")
	l := s.mail.next(t)
	if l.to != "baru@example.com" || !strings.HasPrefix(l.subject, "Selesaikan") {
		t.Errorf("email %+v", l)
	}
	if n := s.count(t, `SELECT count(*) FROM users`); n != 0 {
		t.Error("there is an account before the email was confirmed")
	}
	token := l.token(t)
	if n := s.count(t, `SELECT count(*) FROM email_links WHERE encode(token_hash, 'escape') LIKE '%`+token+`%'`); n != 0 {
		t.Error("the token itself is stored")
	}
	c.choose(400, token, "pendek") // does not use the link up
	c.choose(200, token, "kata-sandi-tes")
	c.want(200, "GET", "/api/items", "")
	s.visitor(t).choose(410, token, "kata-sandi-lain")
	s.visitor(t).choose(410, "bukan-tautan", "kata-sandi-lain")
	s.visitor(t).want(200, "POST", "/api/auth/login", `{"email":"baru@example.com","password":"kata-sandi-tes"}`)
	s.visitor(t).want(403, "POST", "/api/auth/signup", `{"email":"b@example.com","password":"kata-sandi-tes","code":""}`)
}

func TestForgottenPasswordByEmail(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	phone := s.join(t, "a@example.com")
	c := s.visitor(t)
	c.head["Accept-Language"] = "en"
	unknown, known := c.ask(204, "nobody@example.com"), c.ask(204, "a@example.com")
	if unknown != known {
		t.Error("the answer tells who has an account")
	}
	letters := map[string]letter{}
	for range 2 {
		l := s.mail.next(t)
		letters[l.to] = l
	}
	if l := letters["a@example.com"]; !strings.HasPrefix(l.subject, "Choose a new") {
		t.Errorf("email %+v", l)
	}
	phone.want(200, "GET", "/api/items", "") // asking changes nothing
	c.ask(204, "a@example.com")
	second := s.mail.next(t).token(t)
	c.choose(200, letters["a@example.com"].token(t), "kata-sandi-baru")
	phone.want(401, "GET", "/api/items", "")
	c.choose(410, second, "kata-sandi-lagi") // one use ends the others
	s.visitor(t).want(401, "POST", "/api/auth/login", `{"email":"a@example.com","password":"kata-sandi-tes"}`)
	if n := s.count(t, `SELECT count(*) FROM users`); n != 1 {
		t.Errorf("%d accounts", n)
	}
}

func TestLinksEnd(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	a := s.join(t, "a@example.com")
	c := s.visitor(t)
	c.ask(204, "a@example.com")
	token := s.mail.next(t).token(t)
	a.want(204, "PUT", "/api/password", `{"old":"kata-sandi-tes","new":"kata-sandi-baru"}`)
	c.choose(410, token, "kata-sandi-curi")
	c.ask(204, "b@example.com")
	token = s.mail.next(t).token(t)
	s.clock.add(61 * time.Minute)
	c.choose(410, token, "kata-sandi-tes")
}

func TestLinkLimits(t *testing.T) {
	t.Parallel()
	s := open(t, func(o *auth.Options) { o.MailTotal = 8 }, nil)
	c := s.visitor(t)
	c.want(400, "POST", "/api/auth/link", `{"email":"a@example.com","puzzle":"x","answer":"1"}`)
	puzzle, answer := c.solve()
	body := fmt.Sprintf(`{"email":"a@example.com","puzzle":%q,"answer":%q}`, puzzle, answer)
	c.want(204, "POST", "/api/auth/link", body)
	c.want(400, "POST", "/api/auth/link", body) // each puzzle counts once
	puzzle, answer = c.solve()
	s.clock.add(31 * time.Minute)
	c.want(400, "POST", "/api/auth/link", fmt.Sprintf(`{"email":"a@example.com","puzzle":%q,"answer":%q}`, puzzle, answer))
	for _, odd := range []string{`"a b"@example.com`, "a@example.com,b@example.com", "a@localhost", "a@example.com\r\nBcc: b@example.com", "<a@example.com>"} {
		s.visitor(t).ask(400, odd)
	}
	s.visitor(t).ask(204, "a@example.com")
	s.visitor(t).ask(204, "a@example.com")
	s.visitor(t).ask(429, "a@example.com")      // from any address
	s.visitor(t).ask(429, "a+lagi@example.com") // the same mailbox
	s.visitor(t).ask(204, "b@example.com")
	s.visitor(t).ask(204, "c@example.com")
	for range 5 {
		s.mail.next(t)
	}
	s.visitor(t).ask(204, "d@example.com") // no emails left for new accounts, but that is not told
	s.mail.empty(t)
	many := s.visitor(t)
	for range 10 {
		many.want(400, "POST", "/api/auth/link", `{"email":"a@example.com","puzzle":"x","answer":"1"}`)
	}
	many.want(429, "POST", "/api/auth/link", `{"email":"a@example.com","puzzle":"x","answer":"1"}`)
}

func TestAccountsHaveALimit(t *testing.T) {
	t.Parallel()
	s := open(t, func(o *auth.Options) { o.MaxAccounts = 1 }, nil)
	var tokens [3]string
	for i := range tokens {
		s.visitor(t).ask(204, fmt.Sprintf("orang%d@example.com", i))
		tokens[i] = s.mail.next(t).token(t)
	}
	var wg sync.WaitGroup
	for _, token := range tokens {
		c := s.visitor(t)
		wg.Go(func() {
			c.do("POST", "/api/auth/password", "application/json", fmt.Appendf(nil, `{"token":%q,"password":"kata-sandi-tes"}`, token))
		})
	}
	wg.Wait()
	if n := s.count(t, `SELECT count(*) FROM users`); n != 1 {
		t.Errorf("%d accounts, want 1", n)
	}
}

func TestOnlyResetsWhenSignupIsClosed(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	s.join(t, "a@example.com")
	closed, err := auth.New(s.db, auth.Options{Mail: s.mail, MailTotal: 20, Address: "https://wornbook.test"})
	if err != nil {
		t.Fatal(err)
	}
	s.h = New(Deps{DB: s.db, Logger: slog.New(slog.DiscardHandler), Auth: closed, TrustProxy: true, Wardrobe: wardrobe.New(s.db, time.Now, wardrobe.Space{})})
	s.visitor(t).ask(204, "nobody@example.com")
	s.mail.empty(t)
	s.visitor(t).ask(204, "a@example.com")
	s.visitor(t).choose(200, s.mail.next(t).token(t), "kata-sandi-baru")
}

func TestNoLinksWithoutMail(t *testing.T) {
	t.Parallel()
	setup(t, nil)("").want(503, "POST", "/api/auth/link", `{"email":"a@example.com","puzzle":"x","answer":"1"}`)
}

func TestDeletingAnAccount(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	a, b := s.join(t, "a@example.com"), s.join(t, "b@example.com")
	today := time.Now().UTC().Format(time.DateOnly)
	for _, c := range []*client{a, b} {
		shirt, skirt := c.add("Kemeja", "atasan"), c.add("Rok", "bawahan")
		c.want(204, "PUT", "/api/outfits/"+today, fmt.Sprintf(`{"items":[%d,%d],"occasion":"kantor"}`, shirt, skirt))
		c.want(200, "POST", "/api/favourites", fmt.Sprintf(`{"items":[%d,%d]}`, shirt, skirt))
		c.want(204, "PUT", "/api/days/"+today+"/note", `{"note":"rahasia","was":""}`)
		if w := c.do("PUT", "/api/days/"+today+"/photo", "image/png", pic()); w.Code != 204 {
			t.Fatal(w.Code, w.Body)
		}
		if w := c.do("PUT", "/api/body", "image/png", pic()); w.Code != 204 {
			t.Fatal(w.Code, w.Body)
		}
	}
	s.visitor(t).ask(204, "a@example.com")
	token := s.mail.next(t).token(t)
	a.want(403, "POST", "/api/account/delete", `{"password":"bukan-ini-ya"}`)
	a.want(200, "GET", "/api/items", "")
	old := *a.cookie
	a.want(204, "POST", "/api/account/delete", `{"password":"kata-sandi-tes"}`)
	if a.cookie.MaxAge >= 0 {
		t.Error("the cookie stays")
	}
	a.cookie = &old
	a.want(401, "GET", "/api/items", "")
	s.visitor(t).choose(410, token, "kata-sandi-tes") // a link from before does not bring it back

	// Nothing of a is left in any table, and everything of b is.
	rows, err := s.db.Query(context.Background(), `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id'`)
	if err != nil {
		t.Fatal(err)
	}
	var tables []string
	for rows.Next() {
		var n string
		_ = rows.Scan(&n)
		tables = append(tables, n)
	}
	if rows.Err() != nil || len(tables) < 9 {
		t.Fatal(tables, rows.Err())
	}
	for _, n := range tables {
		if left := s.count(t, `SELECT count(*) FROM `+n+` WHERE user_id NOT IN (SELECT id FROM users)`); left != 0 {
			t.Errorf("%d rows left in %s", left, n)
		}
	}
	if n := s.count(t, `SELECT count(*) FROM users`); n != 1 {
		t.Errorf("%d accounts", n)
	}
	if got := b.want(200, "GET", "/api/items", ""); strings.Count(got, `"id"`) != 2 {
		t.Errorf("b lost clothes: %s", got)
	}
	for range 8 {
		b.do("POST", "/api/account/delete", "", []byte(`{"password":"tebak-tebak"}`))
	}
	b.want(429, "POST", "/api/account/delete", `{"password":"kata-sandi-tes"}`)
}

func TestSpaceForPictures(t *testing.T) {
	t.Parallel()
	size := int64(1)
	s := open(t, nil, func(d *Deps) {
		d.Wardrobe = wardrobe.New(d.DB.(*pgxpool.Pool), time.Now, wardrobe.Space{PerUser: 1 << 30, Newcomer: size, Total: 1 << 30})
	})
	a := s.join(t, "a@example.com")
	a.add("Kemeja", "atasan") // starts below the limit, so it fits
	if w := a.upload(`{"name":"Rok","type":"bawahan","occasions":[],"fit":"muat"}`, pic()); w.Code != 409 {
		t.Errorf("over the limit: %d %s", w.Code, w.Body)
	}
	if w := a.do("PUT", "/api/body", "image/png", pic()); w.Code != 409 {
		t.Errorf("body over the limit: %d", w.Code)
	}
	if w := a.do("PUT", "/api/days/2026-01-01/photo", "image/png", pic()); w.Code != 400 {
		t.Errorf("day over the limit: %d", w.Code)
	}
	if _, err := s.db.Exec(context.Background(), `UPDATE users SET created_at = now() - interval '8 days'`); err != nil {
		t.Fatal(err)
	}
	a.add("Rok", "bawahan") // after a week there is more room

	s = open(t, nil, func(d *Deps) {
		d.Wardrobe = wardrobe.New(d.DB.(*pgxpool.Pool), time.Now, wardrobe.Space{PerUser: 1 << 30, Newcomer: 1 << 30, Total: 1, Trusted: map[string]bool{"a@example.com": true}})
	})
	a, b := s.join(t, "a@example.com"), s.join(t, "b@example.com")
	a.add("Kemeja", "atasan")
	if w := b.upload(`{"name":"Rok","type":"bawahan","occasions":[],"fit":"muat"}`, pic()); w.Code != 503 {
		t.Errorf("the server is full: %d %s", w.Code, w.Body)
	}
	a.add("Rok", "bawahan") // strangers cannot lock the owner out
}

func TestPaidFeaturesOnlyForTheList(t *testing.T) {
	t.Parallel()
	f := &fakeAI{}
	s := open(t, nil, func(d *Deps) {
		d.Tagger, d.Fitter, d.Trusted = f, f, map[string]bool{"a@example.com": true}
		d.TagLimit = wardrobe.Limit{PerUser: 5, Total: 5}
	})
	a, b := s.join(t, "a@example.com"), s.join(t, "b@example.com")
	if got := b.want(200, "GET", "/api/auth/session", ""); strings.Contains(got, `"tag":true`) || strings.Contains(got, `"tryon":true`) {
		t.Errorf("b sees paid features: %s", got)
	}
	if w := b.do("POST", "/api/tag", "image/png", pic()); w.Code != 503 {
		t.Errorf("b: %d", w.Code)
	}
	b.want(503, "POST", "/api/tryon", `{"items":[1]}`)
	if w := a.do("POST", "/api/tag", "image/png", pic()); w.Code != 200 || f.calls != 1 {
		t.Errorf("a: %d, %d calls", w.Code, f.calls)
	}
}

func TestOneAccountPerMailbox(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	s.join(t, "nama.saya@gmail.com")
	c := s.visitor(t)
	c.ask(204, "namasaya+2@googlemail.com")
	c.choose(409, s.mail.next(t).token(t), "kata-sandi-tes")
	s.join(t, "nama.saya@example.com") // dots only mean nothing at Gmail
	s.join(t, "namasaya@example.com")
}

func TestALinkSaysWhoseItIs(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	c := s.visitor(t)
	c.ask(204, "a@example.com")
	l := s.mail.next(t)
	if !strings.Contains(l.text, "a@example.com") {
		t.Errorf("the email does not name the account: %s", l.text)
	}
	for range 2 { // looking does not use it up
		if got := c.want(200, "POST", "/api/auth/link/email", fmt.Sprintf(`{"token":%q}`, l.token(t))); !strings.Contains(got, "a@example.com") {
			t.Error(got)
		}
	}
	c.want(410, "POST", "/api/auth/link/email", `{"token":"bukan-tautan"}`)
}

func TestATabOfAnotherAccount(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	a := s.join(t, "a@example.com")
	var session struct{ User struct{ ID int64 } }
	_ = json.Unmarshal([]byte(a.want(200, "GET", "/api/auth/session", "")), &session)
	a.head["X-Account"] = strconv.FormatInt(session.User.ID, 10)
	a.want(200, "GET", "/api/items", "")
	a.cookie = s.join(t, "b@example.com").cookie // the browser has one cookie for all its tabs
	a.want(401, "GET", "/api/items", "")
	a.want(401, "PUT", "/api/days/2026-01-01/note", `{"note":"punya a","was":""}`)
	if n := s.count(t, `SELECT count(*) FROM day_notes`); n != 0 {
		t.Error("a note of a is in the account of b")
	}
}

func TestNoCodeWithOpenSignup(t *testing.T) {
	t.Parallel()
	s := open(t, func(o *auth.Options) { o.SignupCode = code }, nil)
	s.visitor(t).want(403, "POST", "/api/auth/signup", `{"email":"b@example.com","password":"kata-sandi-tes","code":"`+code+`"}`)
}

func TestSamplesAreCounted(t *testing.T) {
	t.Parallel()
	a := open(t, nil, nil).join(t, "a@example.com")
	for range maxSamples / 2 {
		a.want(204, "POST", "/api/samples", "")
		a.want(204, "DELETE", "/api/samples", "")
	}
	a.want(429, "POST", "/api/samples", "")
}

func TestUploadsOfEveryoneTogether(t *testing.T) {
	t.Parallel()
	u := newTurns(1, 2)
	ctx, cancel := context.WithCancel(context.Background())
	one, err1 := u.take(ctx, 1)
	_, err2 := u.take(ctx, 2)
	if err1 != nil || err2 != nil {
		t.Fatal(err1, err2)
	}
	time.AfterFunc(50*time.Millisecond, cancel)
	if _, err := u.take(ctx, 3); err == nil {
		t.Fatal("a third one got in")
	}
	one()
	if _, err := u.take(context.Background(), 3); err != nil {
		t.Fatal(err)
	}
}

func TestOldLinksAreRemoved(t *testing.T) {
	t.Parallel()
	s := open(t, nil, nil)
	s.visitor(t).ask(204, "a@example.com")
	s.mail.next(t)
	s.clock.add(2 * time.Hour)
	s.join(t, "b@example.com")
	s.visitor(t).want(200, "POST", "/api/auth/login", `{"email":"b@example.com","password":"kata-sandi-tes"}`)
	if n := s.count(t, `SELECT count(*) FROM email_links`); n != 0 {
		t.Errorf("%d old links", n)
	}
}
