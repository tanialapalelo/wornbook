// Command server runs Wornbook: the JSON API under /api and the embedded web app
// everywhere else.
//
// `server -healthcheck` asks a running server for /api/health and exits 0 or
// 1. The container image has no curl, so Docker's health check uses this.
//
// `server -reset-password you@example.com` gives an account a new random
// password, prints it and ends the logins of that account.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/tanialapalelo/lemari/internal/ai"
	"github.com/tanialapalelo/lemari/internal/auth"
	"github.com/tanialapalelo/lemari/internal/config"
	"github.com/tanialapalelo/lemari/internal/database"
	"github.com/tanialapalelo/lemari/internal/httpapi"
	"github.com/tanialapalelo/lemari/internal/mail"
	"github.com/tanialapalelo/lemari/internal/wardrobe"
	"github.com/tanialapalelo/lemari/internal/weather"
	"github.com/tanialapalelo/lemari/web"
)

// version is the running build, set with -ldflags "-X main.version=...".
var version = "dev"

func main() {
	healthcheck := flag.Bool("healthcheck", false, "check a running server's /api/health and exit")
	reset := flag.String("reset-password", "", "give the account with this email a new password, print it and exit")
	flag.Parse()
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	run := serve
	if *healthcheck {
		run = checkHealth
	}
	if *reset != "" {
		run = func(*slog.Logger) error { return resetPassword(*reset) }
	}
	if err := run(logger); err != nil {
		logger.Error("stopped", "err", err)
		os.Exit(1)
	}
}

func serve(logger *slog.Logger) error {
	cfg, err := config.FromEnv()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := database.Migrate(ctx, pool); err != nil {
		return err
	}
	options := auth.Options{
		SignupCode: cfg.SignupCode, Open: cfg.SignupOpen, MaxAccounts: cfg.MaxAccounts,
		MailTotal: cfg.MailTotal, Address: cfg.Address, Log: logger,
	}
	if cfg.BrevoKey != "" {
		options.Mail = mail.New(cfg.BrevoKey, cfg.MailFrom, "", &http.Client{Timeout: 20 * time.Second})
	}
	accounts, err := auth.New(pool, options)
	if err != nil {
		return err
	}

	go accounts.Tidy(ctx)

	space := wardrobe.Space{PerUser: int64(cfg.StoragePerUser) << 20, Total: int64(cfg.StorageTotal) << 20, Trusted: cfg.Trusted}
	if space.Newcomer = space.PerUser; cfg.SignupOpen {
		space.Newcomer /= 4
	}

	deps := httpapi.Deps{
		DB: pool, Static: web.Dist(), Logger: logger, Version: version,
		Auth: accounts, Wardrobe: wardrobe.New(pool, time.Now, space),
		TagLimit:   wardrobe.Limit{PerUser: cfg.TagLimit, Total: cfg.TagTotal},
		TryOnLimit: wardrobe.Limit{PerUser: cfg.TryOnLimit, Total: cfg.TryOnTotal},
		TrustProxy: cfg.TrustProxy,
		CountID:    cfg.CountID,
		Trusted:    cfg.Trusted,
		Contact:    cfg.Contact,
		Weather:    weather.New(&http.Client{Timeout: 8 * time.Second}, "", "", time.Now),
	}
	if cfg.AnthropicKey != "" {
		deps.Tagger = ai.NewTagger(cfg.AnthropicKey, cfg.TagModel, "", &http.Client{Timeout: 40 * time.Second})
	}
	if cfg.GeminiKey != "" {
		deps.Fitter = ai.NewFitter(cfg.GeminiKey, cfg.TryOnModel, "", &http.Client{Timeout: 90 * time.Second})
	}
	srv := &http.Server{
		Addr: cfg.Addr, Handler: httpapi.New(deps),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	failed := make(chan error, 1)
	go func() {
		logger.Info("listening", "addr", cfg.Addr, "tag", deps.Tagger != nil, "tryon", deps.Fitter != nil, "signup", accounts.SignupMode(), "mail", accounts.Mails())
		failed <- srv.ListenAndServe()
	}()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	return srv.Shutdown(shutdown)
}

func resetPassword(email string) error {
	cfg, err := config.FromEnv()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := database.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	accounts, err := auth.New(pool, auth.Options{})
	if err != nil {
		return err
	}
	password, err := accounts.ResetPassword(ctx, email)
	if err != nil {
		return err
	}
	fmt.Printf("New password: %s\nLog in with it, then change it in the menu.\n", password)
	return nil
}

func checkHealth(*slog.Logger) error {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/api/health", nil) //nolint:gosec // G704: fixed loopback host, port from our own settings
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(req) //nolint:gosec // G704: fixed loopback host
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return errors.New(fmt.Sprint("health: ", res.Status))
	}
	return nil
}
