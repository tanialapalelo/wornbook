package httpapi

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// Every message in the code has an English version.
func TestEnglishIsComplete(t *testing.T) {
	message := regexp.MustCompile(`(?:writeError\(w, http\.\w+, "\w+", |InvalidError\()("(?:[^"\\]|\\.)*")`)
	seen := 0
	for _, dir := range []string{".", "../wardrobe"} {
		files, err := filepath.Glob(filepath.Join(dir, "*.go"))
		if err != nil {
			t.Fatal(err)
		}
		for _, f := range files {
			if strings.HasSuffix(f, "_test.go") {
				continue
			}
			b, err := os.ReadFile(f)
			if err != nil {
				t.Fatal(err)
			}
			for _, m := range message.FindAllSubmatch(b, -1) {
				text, err := strconv.Unquote(string(m[1]))
				if err != nil {
					t.Fatal(err)
				}
				seen++
				if english[text] == "" && text != "database unreachable" {
					t.Errorf("%s: no English for %q", f, text)
				}
			}
		}
	}
	if seen < 40 {
		t.Fatalf("found only %d messages; does the pattern still fit the code?", seen)
	}
}

func TestMessagesFollowThePage(t *testing.T) {
	c := setup(t, nil)("bahasa@example.com")
	if got := c.want(404, "DELETE", "/api/items/1", ""); !strings.Contains(got, "Tidak ditemukan.") {
		t.Fatal(got)
	}
	c.head = map[string]string{"Accept-Language": "en"}
	if got := c.want(404, "DELETE", "/api/items/1", ""); !strings.Contains(got, "Not found.") {
		t.Fatal(got)
	}
}
