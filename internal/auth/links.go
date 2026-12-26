package auth

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"regexp"
	"strings"
	"time"
)

const (
	linkLife = time.Hour

	linkWindow          = time.Hour
	linkLimitPerIP      = 10
	linkLimitPerMailbox = 3 // so nobody's inbox is flooded
	// A day. Phones of one provider can share an address, so not too few.
	linkDailyPerIP      = 20
	linkDailyPerMailbox = 5

	mailTime = 30 * time.Second
)

// Errors of the links sent by email, and of deleting an account.
var (
	ErrNoMail   = errors.New("sending email is not set up")
	ErrPuzzle   = errors.New("puzzle not solved")
	ErrMailFull = errors.New("daily number of emails reached")
	ErrLink     = errors.New("link used or expired")
	ErrFull     = errors.New("no room for another account")
	ErrMailbox  = errors.New("mailbox already has an account")
)

// Mailer sends one plain text email.
type Mailer interface {
	Send(ctx context.Context, to, subject, text string) error
}

// mailable is stricter than the standard, which allows quotes and spaces. The
// address leaves this server, so only the usual kind will do.
var mailable = regexp.MustCompile("^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]{1,63}(\\.[a-z0-9-]{1,63})+$")

// SignupMode says who can make an account: "open" to anyone with an email,
// "code" with the sign-up code, or "closed".
func (s *Service) SignupMode() string {
	switch {
	case s.open:
		return "open"
	case s.code != "":
		return "code"
	}
	return "closed"
}

// Mails reports whether a forgotten password can be replaced by email.
func (s *Service) Mails() bool { return s.mail != nil }

// mailbox is where an email really arrives. Without it one person could make any
// number of accounts with me+1@, me+2@ and so on.
func mailbox(email string) string {
	at := strings.LastIndexByte(email, '@')
	if at < 0 {
		return email
	}
	name, host := email[:at], email[at+1:]
	name, _, _ = strings.Cut(name, "+")
	if host == "googlemail.com" {
		host = "gmail.com"
	}
	if host == "gmail.com" {
		name = strings.ReplaceAll(name, ".", "")
	}
	return name + "@" + host
}

// site groups IPv6 networks by /48, what one customer can easily have.
func site(ip string) string {
	if p, err := netip.ParsePrefix(ip); err == nil && p.Addr().Is6() {
		if wide, err := p.Addr().Prefix(48); err == nil {
			return wide.String()
		}
	}
	return ip
}

// Puzzle returns something to solve before asking for a link.
func (s *Service) Puzzle() string { return s.puzzles.next(s.now()) }

// SendLink emails a link to choose a password: for a new account when the email
// has none and sign-up is open, for a new password when it has one. The answer
// is the same either way, and comes before the email is looked up, so nobody
// can find out who has an account here.
func (s *Service) SendLink(ctx context.Context, email, puzzle, answer, ip string, english bool) error {
	if s.mail == nil {
		return ErrNoMail
	}
	now := s.now()
	if !s.linkIP.allow(ip, now) || !s.linkIPDay.allow(site(ip), now) {
		return ErrRateLimited
	}
	email = normalizeEmail(email)
	if !plausible(email) || !mailable.MatchString(email) {
		return ErrInvalidEmail
	}
	if !s.puzzles.solved(puzzle, answer, now) {
		return ErrPuzzle
	}
	if box := mailbox(email); !s.linkBox.allow(box, now) || !s.linkBoxDay.allow(box, now) {
		return ErrRateLimited
	}
	if s.mails.over("", now) {
		return ErrMailFull
	}
	// The request ends before the email is looked up and sent.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), mailTime)
	go func() {
		defer cancel()
		if err := s.sendLink(ctx, email, english); err != nil {
			s.log.Error("link not sent", "err", err)
		}
	}()
	return nil
}

func (s *Service) sendLink(ctx context.Context, email string, english bool) error {
	_, err := s.repo.userByEmail(ctx, email)
	isNew := errors.Is(err, errNoUser)
	if err != nil && !isNew {
		return err
	}
	if isNew && !s.open {
		return nil
	}
	// New accounts leave some emails for people who forgot their password. This
	// is only logged: an answer would tell that the email has no account.
	if isNew && !s.newMails.allow("", s.now()) {
		return errors.New("no more emails for new accounts today, see MAIL_DAILY_TOTAL")
	}
	if !s.mails.allow("", s.now()) {
		return ErrMailFull
	}
	token, err := newToken()
	if err != nil {
		return err
	}
	if err := s.repo.createLink(ctx, hashToken(token), email, s.now().Add(linkLife)); err != nil {
		return err
	}
	// After the #, so the token never reaches a server log.
	subject, text := letter(isNew, english, email, s.address+"/#kunci="+token)
	return s.mail.Send(ctx, email, subject, text)
}

func letter(isNew, english bool, email, link string) (subject, text string) {
	switch {
	case isNew && english:
		return "Finish your Wornbook account", "Hi,\n\nChoose a password to start the wardrobe of " + email + ":\n\n" + link +
			"\n\nThe link works once, for one hour. If you did not ask for an account, ignore this email: nothing was made.\n\nWornbook\n"
	case isNew:
		return "Selesaikan akun Wornbook Anda", "Halo,\n\nPilih kata sandi untuk mulai mengisi lemari " + email + ":\n\n" + link +
			"\n\nTautan ini hanya bisa dipakai sekali, dalam satu jam. Kalau Anda tidak meminta akun, abaikan email ini: tidak ada akun yang dibuat.\n\nWornbook\n"
	case english:
		return "Choose a new Wornbook password", "Hi,\n\n" + email + " already has an account. Choose a new password here:\n\n" + link +
			"\n\nThe link works once, for one hour. If you did not ask for it, ignore this email: your password stays as it is.\n\nWornbook\n"
	default:
		return "Pilih kata sandi Wornbook baru", "Halo,\n\n" + email + " sudah punya akun. Pilih kata sandi baru di sini:\n\n" + link +
			"\n\nTautan ini hanya bisa dipakai sekali, dalam satu jam. Kalau bukan Anda yang meminta, abaikan email ini: kata sandi Anda tidak berubah.\n\nWornbook\n"
	}
}

// LinkEmail tells whose link this is, without using it up. The page shows it, so
// nobody chooses a password for the account of someone who sent them a link.
func (s *Service) LinkEmail(ctx context.Context, token, ip string) (string, error) {
	if !s.bySign.allow(ip, s.now()) {
		return "", ErrRateLimited
	}
	return s.repo.linkEmail(ctx, hashToken(token), s.now())
}

// UseLink sets the password of the account a link belongs to, makes the account
// when it is new, and logs in. Every other login of the account ends.
func (s *Service) UseLink(ctx context.Context, token, password, ip string) (Session, error) {
	if !s.bySign.allow(ip, s.now()) {
		return Session{}, ErrRateLimited
	}
	if !longEnough(password) {
		return Session{}, ErrWeakPassword // before the link is used up
	}
	// Hashing is expensive, so not for a link that does not exist.
	email, err := s.repo.linkEmail(ctx, hashToken(token), s.now())
	if err != nil {
		return Session{}, err
	}
	hash, err := s.hash(password)
	if err != nil {
		return Session{}, err
	}
	session, err := s.newSession(User{})
	if err != nil {
		return Session{}, err
	}
	most := 0
	if s.open {
		most = s.maxAccounts
	}
	session.User, err = s.repo.useLink(ctx, hashToken(token), hash, mailbox(email), most, s.now(), session)
	return session, err
}

// DeleteAccount removes a user who knows the password, with everything they
// ever stored.
func (s *Service) DeleteAccount(ctx context.Context, userID int64, password string) error {
	if !s.byUser.allow(idKey(userID), s.now()) {
		return ErrRateLimited
	}
	row, err := s.repo.userByID(ctx, userID)
	if err != nil {
		return err
	}
	ok, err := s.check(password, row.passwordHash)
	if err != nil {
		return fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		return ErrInvalidCredentials
	}
	return s.repo.deleteUser(ctx, row)
}
