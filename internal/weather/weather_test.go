package weather

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestForecast(t *testing.T) {
	calls, down := 0, false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if down {
			w.WriteHeader(500)
			return
		}
		if q := r.URL.Query(); q.Get("latitude") != "-6.21" || q.Get("forecast_days") != "16" {
			t.Errorf("query = %v", q)
		}
		_, _ = w.Write([]byte(`{"daily":{"time":["2026-12-26","2026-12-27"],"weather_code":[82,null],"temperature_2m_max":[28.6,30],"temperature_2m_min":[24.3,24],"precipitation_probability_max":[94,null]}}`))
	}))
	defer srv.Close()
	now := time.Date(2026, 12, 26, 9, 0, 0, 0, time.UTC)
	c := New(srv.Client(), srv.URL, srv.URL, func() time.Time { return now })
	get := func() ([]Day, error) { return c.Forecast(context.Background(), -6.214, 106.845) }

	days, err := get()
	if err != nil || len(days) != 1 || days[0] != (Day{"2026-12-26", 82, 24, 29, 94}) {
		t.Fatalf("got %+v, %v", days, err)
	}
	if _, _ = get(); calls != 1 {
		t.Fatalf("asked %d times within the hour", calls)
	}
	down = true
	now = now.Add(2 * time.Hour)
	if days, err := get(); err != nil || len(days) != 1 || calls != 2 {
		t.Fatalf("an older forecast is better than none: %v, %v, %d calls", days, err, calls)
	}
	now = now.Add(12 * time.Hour)
	if _, err := get(); err == nil {
		t.Fatal("yesterday's forecast must not pass for today's")
	}
	c.calls = maxCalls
	if _, err := get(); !errors.Is(err, ErrBusy) {
		t.Fatalf("err = %v", err)
	}
}

func TestSearch(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("name") == "zzz" {
			_, _ = w.Write([]byte(`{"generationtime_ms":0.1}`))
			return
		}
		_, _ = w.Write([]byte(`{"results":[{"name":"Bandung","admin1":"West Java","country":"Indonesia","latitude":-6.92,"longitude":107.6},{"name":"Monaco","latitude":43.7,"longitude":7.4,"country":"Monaco"}]}`))
	}))
	defer srv.Close()
	c := New(srv.Client(), srv.URL, srv.URL, time.Now)
	got, err := c.Search(context.Background(), "ban", "en")
	if err != nil || len(got) != 2 || got[0] != (Place{"Bandung", "West Java, Indonesia", -6.92, 107.6}) || got[1].Region != "Monaco" {
		t.Fatalf("got %+v, %v", got, err)
	}
	if got, err := c.Search(context.Background(), "zzz", "en"); err != nil || got == nil || len(got) != 0 {
		t.Fatalf("got %v, %v", got, err)
	}
}
