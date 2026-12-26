package ai

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tanialapalelo/lemari/internal/wardrobe"
)

func serve(t *testing.T, status int, body string) (url string, got *map[string]any, head *http.Header) {
	t.Helper()
	got, head = &map[string]any{}, &http.Header{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(raw, got)
		*head = r.Header.Clone()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	return srv.URL, got, head
}

func TestDress_NeverLetsTheServiceStoreThePhoto(t *testing.T) {
	url, got, head := serve(t, 200, `{"status":"completed","steps":[{"type":"thought"},{"type":"model_output","content":[{"type":"image","mime_type":"image/jpeg","data":"aGFzaWw="}]}]}`)
	pic, err := NewFitter("k", "m", url, http.DefaultClient).Dress(context.Background(), []byte("orang"), []Garment{{"atasan", []byte("baju")}, {"sepatu", []byte("sepatu")}})
	if err != nil || string(pic) != "hasil" {
		t.Fatalf("got %q, %v", pic, err)
	}
	if store, sent := (*got)["store"]; !sent || store != false {
		t.Fatalf("store = %v (sent %v); it must be sent as false, or photos are kept for 55 days", store, sent)
	}
	if n := len((*got)["input"].([]any)); n != 4 {
		t.Errorf("sent %d parts, want text + person + 2 garments", n)
	}
	if head.Get("x-goog-api-key") != "k" {
		t.Error("the key must travel in the header")
	}
}

func TestDress_ReportsFailureWithoutLeakingTheAnswer(t *testing.T) {
	for name, c := range map[string]struct {
		status int
		body   string
	}{
		"error status": {400, `{"error":"RAHASIA"}`},
		"no picture":   {200, `{"status":"incomplete","steps":[{"type":"model_output","content":[{"type":"text","text":"RAHASIA"}]}]}`},
		"not json":     {200, `RAHASIA`},
	} {
		t.Run(name, func(t *testing.T) {
			url, _, _ := serve(t, c.status, c.body)
			_, err := NewFitter("k", "m", url, http.DefaultClient).Dress(context.Background(), nil, nil)
			if err == nil || strings.Contains(err.Error(), "RAHASIA") {
				t.Fatalf("err = %v", err)
			}
		})
	}
}

func TestTag(t *testing.T) {
	const ok = `{"id":"m","type":"message","role":"assistant","model":"x","stop_reason":%q,"content":[{"type":"text","text":"{\"name\":\"Kemeja putih\",\"type\":\"atasan\",\"color\":\"putih\",\"occasions\":[\"kantor\"]}"}],"usage":{"input_tokens":1,"output_tokens":1}}`
	url, got, _ := serve(t, 200, strings.Replace(ok, "%q", `"end_turn"`, 1))
	tag, err := NewTagger("k", "model-x", url, http.DefaultClient).Tag(context.Background(), []byte("foto"), false)
	if err != nil || tag.Name != "Kemeja putih" || tag.Type != "atasan" || len(tag.Occasions) != 1 {
		t.Fatalf("got %+v, %v", tag, err)
	}
	if (*got)["model"] != "model-x" || (*got)["output_config"] == nil {
		t.Errorf("request = %v", *got)
	}
	url, _, _ = serve(t, 200, strings.Replace(ok, "%q", `"refusal"`, 1))
	if _, err := NewTagger("k", "m", url, http.DefaultClient).Tag(context.Background(), nil, true); err == nil {
		t.Error("a refusal must be an error")
	}
	url, _, _ = serve(t, 400, `{"type":"error","error":{"type":"invalid_request_error","message":"RAHASIA"}}`)
	if _, err := NewTagger("k", "m", url, http.DefaultClient).Tag(context.Background(), nil, true); err == nil || strings.Contains(err.Error(), "RAHASIA") {
		t.Errorf("err = %v", err)
	}
}

func TestEveryKindHasWordsForTheDrawing(t *testing.T) {
	for _, k := range wardrobe.Types {
		if kinds[k] == "" {
			t.Errorf("no description for %q", k)
		}
	}
}
