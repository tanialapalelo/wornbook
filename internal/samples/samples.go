// Package samples holds a small example wardrobe, so a new account has
// something to play with before its owner has photographed anything.
//
// The photos come from github.com/alexeygrigorev/clothing-dataset (CC0 1.0);
// samples.json keeps the id of each original. There are two sets: women's
// clothes here, men's in pria.
package samples

import (
	"embed"
	"encoding/json"
	"fmt"
	"path"
)

//go:embed samples.json *.png pria
var files embed.FS

// Sample is one example garment with its cut-out PNG.
type Sample struct {
	File      string   `json:"file"`
	Name      string   `json:"name"`
	Type      string   `json:"type"`
	Color     string   `json:"color"`
	Occasions []string `json:"occasions"`
	Fit       string   `json:"fit"`
	Image     []byte   `json:"-"`
}

// The two sets, by folder.
const (
	Women = "."
	Men   = "pria"
)

// All returns every sample of a set.
func All(set string) ([]Sample, error) {
	raw, err := files.ReadFile(path.Join(set, "samples.json"))
	if err != nil {
		return nil, err
	}
	var out []Sample
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("parse samples.json of %q: %w", set, err)
	}
	for i := range out {
		if out[i].Image, err = files.ReadFile(path.Join(set, out[i].File)); err != nil {
			return nil, err
		}
	}
	return out, nil
}
