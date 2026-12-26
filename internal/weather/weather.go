// Package weather asks Open-Meteo for places and forecasts. It needs no key.
// The browser never talks to it: only a rounded position leaves this server.
package weather

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	fresh    = time.Hour      // how long a forecast is used as it is
	stale    = 12 * time.Hour // and when the service cannot be reached
	maxKept  = 200            // forecasts in memory
	maxCalls = 300            // an hour, all accounts together
	maxBody  = 256 << 10
)

// ErrBusy means this server asked too often in the last hour.
var ErrBusy = errors.New("weather: too many calls this hour")

// Place is one answer to a search.
type Place struct {
	Name   string  `json:"name"`
	Region string  `json:"region"`
	Lat    float64 `json:"lat"`
	Lon    float64 `json:"lon"`
}

// Day is the forecast of one date at the place itself.
type Day struct {
	Day  string `json:"day"`
	Code int    `json:"code"` // WMO weather code
	Min  int    `json:"min"`
	Max  int    `json:"max"`
	Rain int    `json:"rain"` // chance in percent
}

type kept struct {
	at   time.Time
	days []Day
}

// Client remembers forecasts, so many page views are one question.
type Client struct {
	http             *http.Client
	places, forecast string
	now              func() time.Time

	mu    sync.Mutex
	kept  map[string]kept
	since time.Time
	calls int
}

// New builds a client; tests pass their own addresses.
func New(c *http.Client, places, forecast string, now func() time.Time) *Client {
	if places == "" {
		places = "https://geocoding-api.open-meteo.com/v1/search"
	}
	if forecast == "" {
		forecast = "https://api.open-meteo.com/v1/forecast"
	}
	return &Client{http: c, places: places, forecast: forecast, now: now, kept: map[string]kept{}}
}

// Search finds places by name, in the language of the page.
func (c *Client) Search(ctx context.Context, name, lang string) ([]Place, error) {
	var out struct {
		Results []struct {
			Name      string  `json:"name"`
			Admin     string  `json:"admin1"`
			Country   string  `json:"country"`
			Latitude  float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
		} `json:"results"`
	}
	if err := c.get(ctx, c.places, url.Values{"name": {name}, "count": {"6"}, "language": {lang}, "format": {"json"}}, &out); err != nil {
		return nil, err
	}
	places := []Place{}
	for _, r := range out.Results {
		region := r.Country
		if r.Admin != "" && r.Admin != r.Name {
			region = strings.TrimSuffix(r.Admin+", "+r.Country, ", ")
		}
		places = append(places, Place{r.Name, region, r.Latitude, r.Longitude})
	}
	return places, nil
}

// Forecast returns today and the two weeks after it.
func (c *Client) Forecast(ctx context.Context, lat, lon float64) ([]Day, error) {
	key := fmt.Sprintf("%.2f,%.2f", lat, lon)
	c.mu.Lock()
	old, ok := c.kept[key]
	c.mu.Unlock()
	if ok && c.now().Sub(old.at) < fresh {
		return old.days, nil
	}
	days, err := c.ask(ctx, lat, lon)
	if err != nil {
		if ok && c.now().Sub(old.at) < stale {
			return old.days, nil
		}
		return nil, err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.kept) >= maxKept {
		clear(c.kept)
	}
	c.kept[key] = kept{c.now(), days}
	return days, nil
}

func (c *Client) ask(ctx context.Context, lat, lon float64) ([]Day, error) {
	var out struct {
		Daily struct {
			Time []string   `json:"time"`
			Code []*float64 `json:"weather_code"`
			Max  []*float64 `json:"temperature_2m_max"`
			Min  []*float64 `json:"temperature_2m_min"`
			Rain []*float64 `json:"precipitation_probability_max"`
		} `json:"daily"`
	}
	err := c.get(ctx, c.forecast, url.Values{
		"latitude": {fmt.Sprintf("%.2f", lat)}, "longitude": {fmt.Sprintf("%.2f", lon)}, "timezone": {"auto"}, "forecast_days": {"16"},
		"daily": {"weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"},
	}, &out)
	if err != nil {
		return nil, err
	}
	at := func(v []*float64, i int) (int, bool) {
		if i >= len(v) || v[i] == nil {
			return 0, false
		}
		return int(math.Round(*v[i])), true
	}
	days := []Day{}
	for i, day := range out.Daily.Time {
		code, ok1 := at(out.Daily.Code, i)
		low, ok2 := at(out.Daily.Min, i)
		high, ok3 := at(out.Daily.Max, i)
		if ok1 && ok2 && ok3 { // the last days are sometimes still empty
			rain, _ := at(out.Daily.Rain, i)
			days = append(days, Day{day, code, low, high, rain})
		}
	}
	if len(days) == 0 {
		return nil, errors.New("weather: empty forecast")
	}
	return days, nil
}

func (c *Client) get(ctx context.Context, address string, query url.Values, out any) error {
	c.mu.Lock()
	if now := c.now(); now.Sub(c.since) >= time.Hour {
		c.since, c.calls = now, 0
	}
	c.calls++
	busy := c.calls > maxCalls
	c.mu.Unlock()
	if busy {
		return ErrBusy
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address+"?"+query.Encode(), nil)
	if err != nil {
		return err
	}
	res, err := c.http.Do(req)
	if err != nil {
		var u *url.Error
		if errors.As(err, &u) { // its text has the address, and that has the place
			err = u.Err
		}
		return fmt.Errorf("weather: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("weather: status %d", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, maxBody)).Decode(out)
}
