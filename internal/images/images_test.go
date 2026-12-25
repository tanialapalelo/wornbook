package images

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"testing"
)

func picture(w, h int) image.Image {
	m := image.NewNRGBA(image.Rect(0, 0, w, h))
	for x := range w / 2 {
		for y := range h {
			m.Set(x, y, color.NRGBA{200, 20, 20, 255})
		}
	}
	return m
}

func TestCutout_ShrinksAndKeepsTransparency(t *testing.T) {
	var in bytes.Buffer
	if err := png.Encode(&in, picture(400, 200)); err != nil {
		t.Fatal(err)
	}
	out, w, h, err := Cutout(t.Context(), in.Bytes(), 100)
	if err != nil || w != 100 || h != 50 {
		t.Fatalf("%dx%d, %v", w, h, err)
	}
	m, err := png.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, a := m.At(10, 25).RGBA(); a != 0xffff {
		t.Error("the garment should stay opaque")
	}
	if _, _, _, a := m.At(90, 25).RGBA(); a != 0 {
		t.Error("the background should stay transparent")
	}
}

func TestPhoto_DropsMetadataAndWhitensTransparency(t *testing.T) {
	var j bytes.Buffer
	if err := jpeg.Encode(&j, picture(64, 64), nil); err != nil {
		t.Fatal(err)
	}
	exif := append([]byte{0xff, 0xe1, 0, 0}, []byte("Exif\x00\x00GPS-6.2,106.8<script>")...)
	binary.BigEndian.PutUint16(exif[2:], uint16(len(exif)-2)) //nolint:gosec // tiny test value
	raw := append(append([]byte{0xff, 0xd8}, exif...), j.Bytes()[2:]...)
	out, err := Photo(t.Context(), raw, 64)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(out, []byte("GPS")) || bytes.Contains(out, []byte("script")) {
		t.Error("metadata survived")
	}
	var p bytes.Buffer
	_ = png.Encode(&p, picture(64, 64))
	out, _ = Photo(t.Context(), p.Bytes(), 64)
	m, _ := jpeg.Decode(bytes.NewReader(out))
	if r, g, b, _ := m.At(60, 30).RGBA(); r < 0xf000 || g < 0xf000 || b < 0xf000 {
		t.Error("transparent parts should become white")
	}
}

func TestRefusesWhatIsNotAPicture(t *testing.T) {
	var ok bytes.Buffer
	_ = png.Encode(&ok, picture(64, 64))
	bomb := bytes.Clone(ok.Bytes()) // claims 60000x60000 in its header
	binary.BigEndian.PutUint32(bomb[16:], 60000)
	binary.BigEndian.PutUint32(bomb[20:], 60000)
	for name, raw := range map[string][]byte{
		"empty": nil, "html": []byte("<html><script>alert(1)</script>"), "svg": []byte("<svg/>"),
		"cut off": ok.Bytes()[:60], "bomb": bomb,
	} {
		if _, _, _, err := Cutout(t.Context(), raw, 100); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
}

func TestRefusesAJPEGWithEndlessScans(t *testing.T) {
	var j bytes.Buffer
	if err := jpeg.Encode(&j, picture(64, 64), nil); err != nil {
		t.Fatal(err)
	}
	raw := append(j.Bytes(), bytes.Repeat([]byte{0xff, 0xda, 0, 2}, maxScans)...)
	if _, err := Photo(t.Context(), raw, 64); !errors.Is(err, ErrInvalid) {
		t.Errorf("err = %v", err)
	}
}

func TestWaitingStopsWithTheRequest(t *testing.T) {
	for range cap(busy) {
		busy <- struct{}{}
	}
	defer func() {
		for range cap(busy) {
			<-busy
		}
	}()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := Photo(ctx, nil, 64); !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v", err)
	}
}
