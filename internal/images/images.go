// Package images turns an uploaded file into a picture the server made itself.
//
// Nothing a browser sends is stored as it came: it is decoded, scaled down and
// encoded again from its pixels. That drops EXIF and GPS data, and a file that
// is secretly something else (HTML, a script) does not survive it.
package images

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/draw"
	"image/jpeg"
	"image/png"

	xdraw "golang.org/x/image/draw"
)

// ErrInvalid means the bytes are not a JPEG or PNG the server will read.
var ErrInvalid = errors.New("not a readable JPEG or PNG")

const (
	// Refuse decompression bombs before decoding. The web app never sends more
	// than 1280 px on the long side.
	maxPixels = 4_000_000
	// A progressive JPEG may repeat its scans without end, each costing a pass
	// over all pixels. Real ones have about ten.
	maxScans = 50
	quality  = 88
)

// busy bounds how many pictures are decoded at once; each can take 70 MB.
var busy = make(chan struct{}, 2)

func wait(ctx context.Context) error {
	select {
	case busy <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Cutout returns a PNG with transparency, at most side px on its long side.
func Cutout(ctx context.Context, raw []byte, side int) (out []byte, w, h int, err error) {
	if err := wait(ctx); err != nil {
		return nil, 0, 0, err
	}
	defer func() { <-busy }()
	img, err := decode(raw, side)
	if err != nil {
		return nil, 0, 0, err
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, 0, 0, err
	}
	return buf.Bytes(), img.Bounds().Dx(), img.Bounds().Dy(), nil
}

// Photo returns a JPEG at most side px on its long side. Transparent parts
// become white.
func Photo(ctx context.Context, raw []byte, side int) ([]byte, error) {
	if err := wait(ctx); err != nil {
		return nil, err
	}
	defer func() { <-busy }()
	img, err := decode(raw, side)
	if err != nil {
		return nil, err
	}
	flat := image.NewRGBA(img.Bounds())
	draw.Draw(flat, flat.Bounds(), image.White, image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), img, image.Point{}, draw.Over)
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, flat, &jpeg.Options{Quality: quality}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func decode(raw []byte, side int) (*image.NRGBA, error) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "jpeg" && format != "png") ||
		cfg.Width < 16 || cfg.Height < 16 || cfg.Width > maxPixels/cfg.Height {
		return nil, ErrInvalid
	}
	// Inside JPEG pixel data 0xff is always escaped, so this only finds scans.
	if format == "jpeg" && bytes.Count(raw, []byte{0xff, 0xda}) > maxScans {
		return nil, ErrInvalid
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, ErrInvalid
	}
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	if long := max(w, h); long > side {
		w, h = max(1, w*side/long), max(1, h*side/long)
	}
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Src, nil)
	return dst, nil
}
