// Package mail sends plain text emails through Brevo's HTTPS API. Many hosts
// block the SMTP ports, and mail from a new address ends up as spam.
package mail

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

const brevo = "https://api.brevo.com"

// Sender sends from one address.
type Sender struct {
	account, from, base string
	client              *http.Client
}

// New makes a Sender. account is the API key. An empty base is Brevo itself;
// tests give their own.
func New(account, from, base string, client *http.Client) *Sender {
	if base == "" {
		base = brevo
	}
	return &Sender{account: account, from: from, base: base, client: client}
}

type address struct {
	Name  string `json:"name,omitempty"`
	Email string `json:"email"`
}

// Send hands one email over. Errors never hold the address or the text: they
// end up in the log, and the text has a secret link.
func (s *Sender) Send(ctx context.Context, to, subject, text string) error {
	body, err := json.Marshal(map[string]any{
		"sender": address{Name: "Wornbook", Email: s.from}, "to": []address{{Email: to}},
		"subject": subject, "textContent": text,
	})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.base+"/v3/smtp/email", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("api-key", s.account)
	req.Header.Set("Content-Type", "application/json")
	res, err := s.client.Do(req)
	if err != nil {
		return fmt.Errorf("send email: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode/100 != 2 {
		var problem struct {
			Code string `json:"code"`
		}
		_ = json.NewDecoder(io.LimitReader(res.Body, 4<<10)).Decode(&problem)
		return fmt.Errorf("send email: Brevo answered %d %q", res.StatusCode, problem.Code)
	}
	return nil
}
