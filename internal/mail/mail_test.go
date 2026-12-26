package mail

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSend(t *testing.T) {
	status := http.StatusCreated
	var got struct {
		Sender      address
		To          []address
		Subject     string
		TextContent string
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v3/smtp/email" || r.Header.Get("api-key") != "kunci" {
			t.Errorf("%s with key %q", r.URL.Path, r.Header.Get("api-key"))
		}
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"code":"unauthorized","message":"a@example.com"}`))
	}))
	defer srv.Close()
	s := New("kunci", "halo@example.com", srv.URL, srv.Client())
	if err := s.Send(context.Background(), "a@example.com", "Hi", "text"); err != nil {
		t.Fatal(err)
	}
	if got.Sender.Email != "halo@example.com" || len(got.To) != 1 || got.To[0].Email != "a@example.com" || got.TextContent != "text" {
		t.Errorf("sent %+v", got)
	}
	status = http.StatusUnauthorized
	err := s.Send(context.Background(), "a@example.com", "Hi", "rahasia")
	if err == nil || !strings.Contains(err.Error(), "401") || strings.Contains(err.Error(), "a@example.com") || strings.Contains(err.Error(), "rahasia") {
		t.Errorf("err = %v", err)
	}
}
