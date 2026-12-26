// Package config reads the server's settings from the environment.
// Secrets only ever arrive this way: never from a file in the repo.
package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
)

const minSignupCode = 12

// Config holds every setting the server needs to start.
type Config struct {
	Addr        string
	DatabaseURL string
	// SignupCode is needed to create an account; empty closes sign-up.
	SignupCode string
	// SignupOpen lets anyone with an email make an account, up to MaxAccounts.
	SignupOpen  bool
	MaxAccounts int
	// Emails with a link to choose a password; off without a key.
	BrevoKey  string
	MailFrom  string
	MailTotal int    // a day, all accounts together
	Address   string // of the web app
	Contact   string // shown on the privacy page
	// Megabytes of pictures.
	StoragePerUser int
	StorageTotal   int
	// Trusted has the emails that may use the paid features and are not bound by
	// StorageTotal; "*" is everyone.
	Trusted map[string]bool

	// TrustProxy reads the client address from X-Forwarded-For.
	TrustProxy bool

	// Reading a garment photo with Claude; off without a key.
	AnthropicKey string
	TagModel     string
	TagLimit     int
	TagTotal     int // all accounts together

	// "Coba di saya" with Gemini; off without a key.
	GeminiKey  string
	TryOnModel string
	TryOnLimit int
	TryOnTotal int

	// CountID is the website in Umami; empty counts nothing.
	CountID string
}

var uuid = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// FromEnv builds a Config from environment variables. docs/deploy.md lists them.
func FromEnv() (Config, error) {
	port := getenv("PORT", "8080")
	if _, err := strconv.Atoi(port); err != nil {
		return Config{}, errors.New("PORT must be a number")
	}
	c := Config{
		Addr:         ":" + port,
		DatabaseURL:  os.Getenv("DATABASE_URL"),
		SignupCode:   os.Getenv("SIGNUP_CODE"),
		TrustProxy:   os.Getenv("TRUST_PROXY") == "true",
		AnthropicKey: os.Getenv("ANTHROPIC_API_KEY"),
		TagModel:     getenv("TAG_MODEL", "claude-sonnet-5-6"),
		GeminiKey:    os.Getenv("GEMINI_API_KEY"),
		TryOnModel:   getenv("TRYON_MODEL", "gemini-nano-banana-3"),
		CountID:      os.Getenv("UMAMI_WEBSITE_ID"),
	}
	c.SignupOpen = os.Getenv("SIGNUP_OPEN") == "true"
	c.BrevoKey = os.Getenv("BREVO_API_KEY")
	c.MailFrom = os.Getenv("MAIL_FROM")
	c.Address = os.Getenv("PUBLIC_URL")
	c.Contact = os.Getenv("CONTACT_EMAIL")
	c.Trusted = map[string]bool{}
	for _, email := range strings.Split(os.Getenv("TRUSTED_EMAILS"), ",") {
		if email = strings.ToLower(strings.TrimSpace(email)); email != "" {
			c.Trusted[email] = true
		}
	}
	if len(c.Trusted) == 0 && (c.AnthropicKey != "" || c.GeminiKey != "") {
		return Config{}, errors.New("an AI key needs TRUSTED_EMAILS: who may spend your money, or * for everyone")
	}
	if c.SignupOpen && c.SignupCode != "" {
		return Config{}, errors.New("SIGNUP_OPEN and SIGNUP_CODE cannot be used together")
	}
	if err := c.checkMail(); err != nil {
		return Config{}, err
	}
	if c.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is required")
	}
	if c.SignupCode != "" && len(c.SignupCode) < minSignupCode {
		return Config{}, fmt.Errorf("SIGNUP_CODE must have at least %d characters", minSignupCode)
	}
	if c.CountID != "" && !uuid.MatchString(c.CountID) {
		return Config{}, errors.New("UMAMI_WEBSITE_ID must be the id Umami shows for the website, such as 01234567-89ab-cdef-0123-456789abcdef")
	}
	for _, n := range []struct {
		to       *int
		key      string
		fallback int
	}{
		{&c.TagLimit, "TAG_DAILY_LIMIT", 100}, {&c.TagTotal, "TAG_DAILY_TOTAL", 300},
		{&c.TryOnLimit, "TRYON_DAILY_LIMIT", 10}, {&c.TryOnTotal, "TRYON_DAILY_TOTAL", 30},
		{&c.MaxAccounts, "MAX_ACCOUNTS", 200}, {&c.MailTotal, "MAIL_DAILY_TOTAL", 100},
		{&c.StoragePerUser, "STORAGE_PER_ACCOUNT_MB", 200}, {&c.StorageTotal, "STORAGE_TOTAL_MB", 5000},
	} {
		var err error
		if *n.to, err = count(n.key, n.fallback); err != nil {
			return Config{}, err
		}
	}
	return c, nil
}

// checkMail refuses a start with half of the settings: a sign-up page that
// never sends an email is worse than none.
func (c Config) checkMail() error {
	if c.SignupOpen && (c.BrevoKey == "" || c.Contact == "") {
		return errors.New("SIGNUP_OPEN needs BREVO_API_KEY and CONTACT_EMAIL")
	}
	if c.BrevoKey == "" {
		return nil
	}
	if c.MailFrom == "" {
		return errors.New("BREVO_API_KEY needs MAIL_FROM, a sender that is verified at Brevo")
	}
	u, err := url.Parse(c.Address)
	if err != nil || u.Host == "" || strings.Trim(u.Path, "/") != "" || (u.Scheme != "https" && u.Hostname() != "localhost") {
		return errors.New("BREVO_API_KEY needs PUBLIC_URL, such as https://wornbook.example.com")
	}
	return nil
}

func count(key string, fallback int) (int, error) {
	n, err := strconv.Atoi(getenv(key, strconv.Itoa(fallback)))
	if err != nil || n < 0 {
		return 0, fmt.Errorf("%s must be a number, 0 or more", key)
	}
	return n, nil
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
