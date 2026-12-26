package httpapi

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/tanialapalelo/lemari/internal/weather"
)

type fakeWeather struct{ down bool }

func (f *fakeWeather) Search(_ context.Context, name, lang string) ([]weather.Place, error) {
	if f.down {
		return nil, errors.New("down")
	}
	return []weather.Place{{Name: name, Region: lang, Lat: 1.23456, Lon: 2}}, nil
}

func (f *fakeWeather) Forecast(context.Context, float64, float64) ([]weather.Day, error) {
	if f.down {
		return nil, errors.New("down")
	}
	return []weather.Day{{Day: "2026-12-26", Code: 61, Min: 24, Max: 31, Rain: 80}}, nil
}

func has(t *testing.T, got, want string) {
	t.Helper()
	if !strings.Contains(got, want) {
		t.Fatalf("want %s in %s", want, got)
	}
}

func TestWashing(t *testing.T) {
	as := setup(t, nil)
	a, b := as("cuci-a@example.com"), as("cuci-b@example.com")
	id := a.add("Kemeja", "atasan")
	b.want(204, "PUT", "/api/laundry", fmt.Sprintf(`{"items":[%d],"washing":true}`, id))
	has(t, a.want(200, "GET", "/api/items", ""), `"washing":false`) // not somebody else's to wash
	a.want(204, "PUT", "/api/laundry", fmt.Sprintf(`{"items":[%d],"washing":true}`, id))
	a.want(204, "PUT", fmt.Sprintf("/api/items/%d", id), `{"name":"Kemeja biru","type":"atasan","color":"","occasions":[],"fit":"muat"}`)
	has(t, a.want(200, "GET", "/api/items", ""), `"washing":true`)
}

func TestFavourites(t *testing.T) {
	as := setup(t, nil)
	a, b := as("fav-a@example.com"), as("fav-b@example.com")
	has(t, a.want(200, "GET", "/api/favourites", ""), `[]`)
	top, skirt := a.add("Kemeja", "atasan"), a.add("Rok", "bawahan")
	first := a.want(200, "POST", "/api/favourites", fmt.Sprintf(`{"items":[%d,%d]}`, top, skirt))
	if again := a.want(200, "POST", "/api/favourites", fmt.Sprintf(`{"items":[%d,%d,%d]}`, skirt, top, top)); again != first {
		t.Fatalf("the same clothes twice: %s and %s", first, again)
	}
	a.want(200, "POST", "/api/favourites", fmt.Sprintf(`{"items":[%d]}`, top))
	a.want(400, "POST", "/api/favourites", `{"items":[]}`)
	b.want(404, "POST", "/api/favourites", fmt.Sprintf(`{"items":[%d]}`, top))
	has(t, b.want(200, "GET", "/api/favourites", ""), `[]`)
	var id int64
	if _, err := fmt.Sscanf(first, `{"id":%d}`, &id); err != nil {
		t.Fatal(err)
	}
	b.want(404, "DELETE", fmt.Sprintf("/api/favourites/%d", id), "")
	a.want(204, "DELETE", fmt.Sprintf("/api/items/%d", top), "")
	if got := a.want(200, "GET", "/api/favourites", ""); got != fmt.Sprintf(`[{"id":%d,"items":[%d]}]`+"\n", id, skirt) {
		t.Fatalf("after deleting a garment: %s", got)
	}
	a.want(204, "DELETE", fmt.Sprintf("/api/favourites/%d", id), "")
	has(t, a.want(200, "GET", "/api/favourites", ""), `[]`)
	a.want(200, "GET", "/api/items", "")
}

func TestNotesAndPhotos(t *testing.T) {
	as := setup(t, nil)
	a, b := as("hari-a@example.com"), as("hari-b@example.com")
	day := time.Now().UTC().Format(time.DateOnly)
	at, span := "/api/days/"+day, "/api/outfits?from="+day+"&to="+day
	a.want(204, "PUT", at+"/note", `{"note":"  Makan siang\r\nsama tim  "}`)
	has(t, a.want(200, "GET", span, ""), `"notes":[{"day":"`+day+`","note":"Makan siang\nsama tim","photo":false}]`)
	has(t, a.want(200, "GET", span, ""), `"first":"`+day+`"`)
	has(t, b.want(200, "GET", span, ""), `"notes":[]`)
	a.want(400, "PUT", at+"/note", `{"note":"`+strings.Repeat("a", 501)+`"}`)
	a.want(204, "PUT", at+"/note", `{"note":"a\u0000\u000bb"}`)
	has(t, a.want(200, "GET", span, ""), `"note":"ab"`)
	// A page that does not know the newest note cannot undo it.
	a.want(409, "PUT", at+"/note", `{"note":"lama","was":"Makan siang"}`)
	a.want(204, "PUT", at+"/note", `{"note":"ab","was":""}`) // the same text arriving twice
	a.want(204, "PUT", at+"/note", `{"note":"ab c","was":"ab"}`)
	b.want(204, "PUT", at+"/note", `{"note":"b","was":""}`)
	b.want(204, "PUT", at+"/note", `{"note":"","was":"b"}`)
	a.want(404, "PUT", "/api/days/kemarin/note", `{"note":"a"}`)

	a.want(404, "GET", at+"/photo", "")
	if w := a.do("PUT", at+"/photo", "image/png", pic()); w.Code != 204 {
		t.Fatalf("photo: %d %s", w.Code, w.Body)
	}
	if w := a.do("PUT", at+"/photo", "image/png", []byte("bukan foto")); w.Code != 400 {
		t.Fatalf("not a photo: %d", w.Code)
	}
	later := "/api/days/" + time.Now().AddDate(0, 0, 3).Format(time.DateOnly)
	if w := a.do("PUT", later+"/photo", "image/png", pic()); w.Code != 400 {
		t.Fatalf("a photo of the future: %d", w.Code)
	}
	w := a.do("GET", at+"/photo", "", nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != "image/jpeg" || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("got %d %v", w.Code, w.Header())
	}
	b.want(404, "GET", at+"/photo", "")
	b.want(204, "DELETE", at+"/photo", "")
	a.want(200, "GET", at+"/photo", "")

	a.want(204, "PUT", at+"/note", `{"note":""}`)
	has(t, a.want(200, "GET", span, ""), `"note":"","photo":true`)
	a.want(204, "DELETE", at+"/photo", "")
	has(t, a.want(200, "GET", span, ""), `"notes":[]`)
}

func TestAsks(t *testing.T) {
	a := &asks{most: maxAsks}
	for range maxAsks {
		if !a.allow(1) {
			t.Fatal("stopped too early")
		}
	}
	if a.allow(1) || !a.allow(2) {
		t.Fatal("the limit is per account")
	}
}

func TestWeather(t *testing.T) {
	sky := &fakeWeather{}
	as := setup(t, func(d *Deps) { d.Weather = sky })
	as("").want(401, "GET", "/api/weather", "")
	c := as("cuaca@example.com")
	has(t, c.want(200, "GET", "/api/weather", ""), `{"days":[],"place":""}`)
	has(t, c.want(200, "POST", "/api/places", `{"name":"Jakarta"}`), `"region":"id"`)
	has(t, c.want(200, "POST", "/api/places", `{"name":" "}`), `[]`)
	c.want(204, "PUT", "/api/place", `{"name":"Jakarta","lat":-6.21462,"lon":106.84513}`)
	has(t, c.want(200, "GET", "/api/weather", ""), `"rain":80`)
	c.want(400, "PUT", "/api/place", `{"name":"Jakarta","lat":-96,"lon":106}`)
	sky.down = true
	has(t, c.want(200, "GET", "/api/weather", ""), `{"days":[],"place":"Jakarta"}`)
	c.want(502, "POST", "/api/places", `{"name":"Jakarta"}`)
	c.want(204, "PUT", "/api/place", `{"name":"","lat":5,"lon":5}`)
	has(t, c.want(200, "GET", "/api/weather", ""), `"place":""`)
}
