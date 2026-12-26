package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgxpool"
)

// SessionLifetime is how long a login lasts.
const SessionLifetime = 30 * 24 * time.Hour

const (
	minPasswordLen = 10
	maxPasswordLen = 128

	loginWindow      = 10 * time.Minute
	loginLimitPerIP  = 20
	loginLimitPerKey = 8 // per email from one address
	// Across all addresses. High, because reaching it locks the owner out too.
	loginLimitPerEmail = 200

	maxEmailLen = 254
)

// Domain errors; handlers map them to status codes.
var (
	ErrInvalidEmail       = errors.New("invalid email")
	ErrWeakPassword       = errors.New("password must be 10 to 128 characters")
	ErrSamePassword       = errors.New("new password equals the old one")
	ErrWrongCode          = errors.New("wrong sign-up code")
	ErrEmailTaken         = errors.New("email already has an account")
	ErrInvalidCredentials = errors.New("wrong email or password")
	ErrRateLimited        = errors.New("too many login attempts")
	ErrNoSession          = errors.New("no valid session")

	errNoUser = errors.New("no such user")
)

// Options configure a Service.
type Options struct {
	// SignupCode must be given to create an account. Empty closes sign-up.
	SignupCode string
	// Open lets anyone make an account with a link sent by email, until there
	// are MaxAccounts. It needs Mail.
	Open        bool
	MaxAccounts int
	// Mail sends the links, also for forgotten passwords. nil is off.
	Mail      Mailer
	MailTotal int    // emails a day, all accounts together
	Address   string // of the web app, for the links: https://example.com
	Log       *slog.Logger
	// Now is the clock; nil means time.Now. Tests pin it.
	Now func() time.Time
}

// Service holds the account rules.
type Service struct {
	repo    repository
	code    string
	now     func() time.Time
	byIP    *limiter
	byKey   *limiter // email and ip together
	byEmail *limiter
	bySign  *limiter
	byUser  *limiter // password changes and deleting the account
	// hashing bounds how many passwords are hashed at once: each one takes
	// 19 MiB, so a burst of logins must queue instead of exhausting memory.
	hashing chan struct{}

	open        bool
	maxAccounts int
	mail        Mailer
	address     string
	log         *slog.Logger
	puzzles     *puzzles
	linkIP      *limiter
	linkIPDay   *limiter
	linkBox     *limiter
	linkBoxDay  *limiter
	mails       *limiter // all together, a day
	newMails    *limiter // the part for new accounts
	// dummyHash is checked when the email is unknown, so a login takes about
	// as long whether or not the account exists.
	dummyHash string
}

// New builds the service on a Postgres pool.
func New(db *pgxpool.Pool, opts Options) (*Service, error) {
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	log := opts.Log
	if log == nil {
		log = slog.New(slog.DiscardHandler)
	}
	dummy, err := hashPassword("not-a-real-password")
	if err != nil {
		return nil, err
	}
	return &Service{
		repo:      repository{db: db},
		code:      opts.SignupCode,
		now:       now,
		byIP:      newLimiter(loginLimitPerIP, loginWindow),
		byKey:     newLimiter(loginLimitPerKey, loginWindow),
		byEmail:   newLimiter(loginLimitPerEmail, loginWindow),
		bySign:    newLimiter(loginLimitPerIP, loginWindow),
		byUser:    newLimiter(loginLimitPerKey, loginWindow),
		hashing:   make(chan struct{}, 4),
		dummyHash: dummy,

		open:        opts.Open,
		maxAccounts: opts.MaxAccounts,
		mail:        opts.Mail,
		address:     strings.TrimRight(opts.Address, "/"),
		log:         log,
		puzzles:     newPuzzles(),
		linkIP:      newLimiter(linkLimitPerIP, linkWindow),
		linkIPDay:   newLimiter(linkDailyPerIP, 24*time.Hour),
		linkBox:     newLimiter(linkLimitPerMailbox, linkWindow),
		linkBoxDay:  newLimiter(linkDailyPerMailbox, 24*time.Hour),
		newMails:    newLimiter(opts.MailTotal*7/10, 24*time.Hour),
		mails:       newLimiter(opts.MailTotal, 24*time.Hour),
	}, nil
}

// Session is a freshly created login: the raw token goes in the cookie.
type Session struct {
	User    User
	Token   string
	Expires time.Time
}

// SignUp creates an account for someone who has the sign-up code and logs them
// in. The code is checked before anything else, so without it the answer never
// tells whether an email has an account.
func (s *Service) SignUp(ctx context.Context, email, password, code, ip string) (Session, error) {
	if !s.bySign.allow(ip, s.now()) {
		return Session{}, ErrRateLimited
	}
	// With open sign-up only a confirmed email makes an account.
	if s.open || s.code == "" || !sameSecret(code, s.code) {
		return Session{}, ErrWrongCode
	}
	email = normalizeEmail(email)
	if _, err := mail.ParseAddress(email); err != nil || strings.ContainsAny(email, " <>") || !plausible(email) {
		return Session{}, ErrInvalidEmail
	}
	if !longEnough(password) {
		return Session{}, ErrWeakPassword
	}
	hash, err := s.hash(password)
	if err != nil {
		return Session{}, err
	}
	user, err := s.repo.createUser(ctx, email, hash)
	if err != nil {
		return Session{}, err
	}
	return s.startSession(ctx, userRow{User: user, passwordHash: hash})
}

// Login checks the password and starts a session. ip is the client address,
// used only for rate limiting.
func (s *Service) Login(ctx context.Context, email, password, ip string) (Session, error) {
	email = normalizeEmail(email)
	now := s.now()
	// The order matters: an address that is blocked must not use up memory or
	// the attempts of somebody else's email.
	if !s.byIP.allow(ip, now) {
		return Session{}, ErrRateLimited
	}
	if !plausible(email) {
		return Session{}, ErrInvalidCredentials
	}
	if !s.byKey.allow(email+"\n"+ip, now) || !s.byEmail.allow(email, now) {
		return Session{}, ErrRateLimited
	}

	row, err := s.repo.userByEmail(ctx, email)
	if errors.Is(err, errNoUser) {
		_, _ = s.check(password, s.dummyHash)
		return Session{}, ErrInvalidCredentials
	}
	if err != nil {
		return Session{}, err
	}
	ok, err := s.check(password, row.passwordHash)
	if err != nil {
		return Session{}, fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		return Session{}, ErrInvalidCredentials
	}
	return s.startSession(ctx, row)
}

// ChangePassword replaces the password of a logged-in user who knows the
// current one. Every login of the account ends; the returned one replaces them.
func (s *Service) ChangePassword(ctx context.Context, userID int64, old, next string) (Session, error) {
	if !longEnough(next) {
		return Session{}, ErrWeakPassword
	}
	if !s.byUser.allow(idKey(userID), s.now()) {
		return Session{}, ErrRateLimited
	}
	row, err := s.repo.userByID(ctx, userID)
	if err != nil {
		return Session{}, err
	}
	ok, err := s.check(old, row.passwordHash)
	if err != nil {
		return Session{}, fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		return Session{}, ErrInvalidCredentials
	}
	if old == next {
		return Session{}, ErrSamePassword
	}
	hash, err := s.hash(next)
	if err != nil {
		return Session{}, err
	}
	session, err := s.newSession(row.User)
	if err != nil {
		return Session{}, err
	}
	return session, s.repo.changePassword(ctx, row, hash, &session)
}

// ResetPassword gives an account a new random password and ends its logins. It
// is only reachable from the command line of the server, never over HTTP.
func (s *Service) ResetPassword(ctx context.Context, email string) (string, error) {
	row, err := s.repo.userByEmail(ctx, normalizeEmail(email))
	if err != nil {
		return "", err
	}
	password := rand.Text()
	hash, err := s.hash(password)
	if err != nil {
		return "", err
	}
	return password, s.repo.changePassword(ctx, row, hash, nil)
}

// Tidy removes expired logins and links now and then, until ctx ends. An address
// that asked for a link and never used it must not stay here.
func (s *Service) Tidy(ctx context.Context) {
	for {
		if err := s.repo.deleteExpired(ctx, s.now()); err != nil && ctx.Err() == nil {
			s.log.Error("tidying failed", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Hour):
		}
	}
}

// Logout ends the session behind token. An unknown token is not an error.
func (s *Service) Logout(ctx context.Context, token string) error {
	return s.repo.deleteSession(ctx, hashToken(token))
}

// UserForToken returns the user a session cookie belongs to, or ErrNoSession.
func (s *Service) UserForToken(ctx context.Context, token string) (User, error) {
	return s.repo.userBySession(ctx, hashToken(token), s.now())
}

func (s *Service) startSession(ctx context.Context, user userRow) (Session, error) {
	session, err := s.newSession(user.User)
	if err != nil {
		return Session{}, err
	}
	if err := s.repo.createSession(ctx, hashToken(session.Token), user, session.Expires); err != nil {
		return Session{}, err
	}
	// Best effort: a failed cleanup must not fail the login.
	_ = s.repo.deleteExpired(ctx, s.now())
	return session, nil
}

// newSession makes a login that is not stored yet.
func (s *Service) newSession(user User) (Session, error) {
	token, err := newToken()
	if err != nil {
		return Session{}, err
	}
	return Session{User: user, Token: token, Expires: s.now().Add(SessionLifetime)}, nil
}

func newToken() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

func idKey(id int64) string { return strconv.FormatInt(id, 10) }

func (s *Service) hash(password string) (string, error) {
	s.hashing <- struct{}{}
	defer func() { <-s.hashing }()
	return hashPassword(password)
}

func (s *Service) check(password, hash string) (bool, error) {
	s.hashing <- struct{}{}
	defer func() { <-s.hashing }()
	return verifyPassword(password, hash)
}

// sameSecret compares in constant time, whatever the lengths.
func sameSecret(a, b string) bool {
	x, y := sha256.Sum256([]byte(a)), sha256.Sum256([]byte(b))
	return subtle.ConstantTimeCompare(x[:], y[:]) == 1
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func longEnough(password string) bool {
	n := utf8.RuneCountInString(password)
	return n >= minPasswordLen && n <= maxPasswordLen
}

// plausible refuses what can never be a stored email.
func plausible(email string) bool {
	return len(email) <= maxEmailLen && utf8.ValidString(email) && !strings.ContainsRune(email, 0)
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}
