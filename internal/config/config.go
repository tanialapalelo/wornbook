// Package config reads the server's settings from the environment.
// Secrets only ever arrive this way: never from a file in the repo.
package config

import (
	"errors"
	"fmt"
	"os"
	"regexp"
	"strconv"
)

const minSignupCode = 12

// Config holds every setting the server needs to start.
type Config struct {
	Addr        string
	DatabaseURL string
	// SignupCode is needed to create an account; empty closes sign-up.
	SignupCode string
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
	} {
		var err error
		if *n.to, err = count(n.key, n.fallback); err != nil {
			return Config{}, err
		}
	}
	return c, nil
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
