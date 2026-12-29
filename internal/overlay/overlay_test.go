package overlay

import (
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"testing"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

func writeSolidPNG(t *testing.T, dir, name string, w, h int, c color.RGBA) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, c)
		}
	}
	p := filepath.Join(dir, name)
	f, err := os.Create(p)
	if err != nil {
		t.Fatalf("create png: %v", err)
	}
	if err := png.Encode(f, img); err != nil {
		_ = f.Close()
		t.Fatalf("encode png: %v", err)
	}
	if err := f.Close(); err != nil {
		t.Fatalf("close png: %v", err)
	}
	return p
}

func opaqueBuffer(w, h int, c color.RGBA) []byte {
	buf := make([]byte, w*h*4)
	for i := 0; i < len(buf); i += 4 {
		buf[i+0] = c.R
		buf[i+1] = c.G
		buf[i+2] = c.B
		buf[i+3] = c.A
	}
	return buf
}

func countChangedPixels(a, b []byte) int {
	n := 0
	for i := 0; i < len(a); i += 4 {
		if a[i] != b[i] || a[i+1] != b[i+1] || a[i+2] != b[i+2] {
			n++
		}
	}
	return n
}

func regionDiff(a, b []byte, w, x0, y0, x1, y1 int) int {
	n := 0
	for y := y0; y < y1; y++ {
		for x := x0; x < x1; x++ {
			o := (y*w + x) * 4
			if a[o] != b[o] || a[o+1] != b[o+1] || a[o+2] != b[o+2] {
				n++
			}
		}
	}
	return n
}

func sampleWaveform(n int) []float32 {
	out := make([]float32, n)
	for i := range out {
		t := float64(i) / float64(n-1)
		out[i] = float32(0.2 + 0.75*math.Abs(math.Sin(t*math.Pi*3.0)))
	}
	return out
}

func TestNewValidation(t *testing.T) {
	if _, err := New(0, 1080, config.OverlayConfig{}, nil); err == nil {
		t.Fatal("expected error for zero width")
	}
	if _, err := New(1920, -1, config.OverlayConfig{}, nil); err == nil {
		t.Fatal("expected error for negative height")
	}
	_, err := New(640, 360, config.OverlayConfig{FontPath: "/nonexistent/font.ttf"}, nil)
	if err == nil {
		t.Fatal("expected error for missing explicit font_path")
	}
}

func TestCardRenderingWithCoverAndFallback(t *testing.T) {
	dir := t.TempDir()
	coverPath := writeSolidPNG(t, dir, "cover.png", 120, 80, color.RGBA{R: 255, G: 64, B: 32, A: 255})

	tracks := []config.Track{
		{StartSec: 0, Artist: "Artist One", Title: "Opening Track", Art: coverPath},
		{StartSec: 60, Artist: "Artist Two", Title: "A Very Long Track Title That Should Gracefully Truncate With Ellipsis", Art: filepath.Join(dir, "missing.jpg")},
	}

	ov, err := New(1280, 720, config.OverlayConfig{WaveformStyle: "mirrored_bars", Position: "bottom"}, tracks)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	if len(ov.cards) != 2 {
		t.Fatalf("expected 2 cached cards, got %d", len(ov.cards))
	}

	for i, tr := range tracks {
		card := ov.cards[trackKey(tr)]
		if card == nil {
			t.Fatalf("track %d card is nil", i)
		}
		if card.Bounds().Dx() <= 0 || card.Bounds().Dy() <= 0 {
			t.Fatalf("track %d card has invalid bounds: %v", i, card.Bounds())
		}
		// Ensure rounded corners outside the shadow pad remain transparent/low alpha.
		cornerA := card.RGBAAt(0, 0).A
		if cornerA > 16 {
			t.Fatalf("track %d expected transparent outer corner, got alpha=%d", i, cornerA)
		}
		// Ensure card interior has opaque/translucent content.
		cx, cy := card.Bounds().Dx()/2, card.Bounds().Dy()/2
		if card.RGBAAt(cx, cy).A < 100 {
			t.Fatalf("track %d expected visible card body at center, got alpha=%d", i, card.RGBAAt(cx, cy).A)
		}
	}

	// Verify cover image colors actually made it into track 0's album art area.
	card0 := ov.cards[trackKey(tracks[0])]
	layout := computeCardLayout(1280, 720, "bottom")
	artCenterX := int(layout.shadowPad + layout.artPad + layout.artSize/2)
	artCenterY := int(layout.shadowPad + layout.artPad + layout.artSize/2)
	p := card0.RGBAAt(artCenterX, artCenterY)
	if p.R < 200 || p.G > 110 || p.B > 80 {
		t.Fatalf("expected reddish cover art pixel at (%d,%d), got %+v", artCenterX, artCenterY, p)
	}
}

func TestCompositeAlphaAndStyles(t *testing.T) {
	cases := []struct {
		name     string
		style    string
		position string
	}{
		{name: "mirrored_bars_bottom", style: "mirrored_bars", position: "bottom"},
		{name: "mirrored_bars_top", style: "mirrored_bars", position: "top"},
		{name: "line_bottom", style: "line", position: "bottom"},
		{name: "line_top", style: "line", position: "top"},
		{name: "bars_bottom", style: "bars", position: "bottom"},
		{name: "bars_top", style: "bars", position: "top"},
		{name: "spectrum_bottom", style: "spectrum", position: "bottom"},
		{name: "spectrum_top", style: "spectrum", position: "top"},
		{name: "circular_bottom", style: "circular", position: "bottom"},
		{name: "none_bottom", style: "none", position: "bottom"},
	}

	const w, h = 640, 360
	track := config.Track{StartSec: 0, Artist: "DJ Test", Title: "Snapshot Track"}
	af := audio.FrameData{
		Bass:     0.8,
		Mid:      0.5,
		High:     0.4,
		Beat:     0.7,
		Waveform: sampleWaveform(64),
		Spectrum: sampleWaveform(64),
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := config.OverlayConfig{WaveformStyle: tc.style, Position: tc.position}
			ov, err := New(w, h, cfg, []config.Track{track})
			if err != nil {
				t.Fatalf("New: %v", err)
			}

			base := opaqueBuffer(w, h, color.RGBA{R: 12, G: 14, B: 22, A: 255})
			noCard := append([]byte(nil), base...)
			halfCard := append([]byte(nil), base...)
			fullCard := append([]byte(nil), base...)

			ov.Composite(noCard, track, af, 0.0)
			ov.Composite(halfCard, track, af, 0.5)
			ov.Composite(fullCard, track, af, 1.0)

			// Waveform should modify the expected anchor region.
			topDiff := regionDiff(base, noCard, w, 0, 0, w, h/2)
			botDiff := regionDiff(base, noCard, w, 0, h/2, w, h)
			switch tc.style {
			case "none":
				if topDiff != 0 || botDiff != 0 {
					t.Fatalf("none waveform expected no changes, got top=%d bot=%d", topDiff, botDiff)
				}
			case "circular":
				if topDiff == 0 || botDiff == 0 {
					t.Fatalf("circular waveform expected changes in both halves, got top=%d bot=%d", topDiff, botDiff)
				}
			default:
				if tc.position == "bottom" {
					if botDiff == 0 || topDiff != 0 {
						t.Fatalf("bottom waveform expected changes only in bottom half, got top=%d bot=%d", topDiff, botDiff)
					}
				} else {
					if topDiff == 0 || botDiff != 0 {
						t.Fatalf("top waveform expected changes only in top half, got top=%d bot=%d", topDiff, botDiff)
					}
				}
			}

			// Card at alpha=1 should change strictly more pixels than alpha=0.
			cardDiffHalf := countChangedPixels(noCard, halfCard)
			cardDiffFull := countChangedPixels(noCard, fullCard)
			if cardDiffFull == 0 {
				t.Fatal("expected track card to modify frame at alpha=1")
			}
			if cardDiffHalf == 0 {
				t.Fatal("expected track card to modify frame at alpha=0.5")
			}
		})
	}
}

func TestCompositeStyleSwitching(t *testing.T) {
	const w, h = 640, 360
	track := config.Track{StartSec: 0, Artist: "DJ Test", Title: "Switch Track"}
	af := audio.FrameData{
		Beat:     0.5,
		Waveform: sampleWaveform(64),
		Spectrum: sampleWaveform(64),
	}

	ov, err := New(w, h, config.OverlayConfig{WaveformStyle: "mirrored_bars", Position: "bottom"}, []config.Track{track})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	base := opaqueBuffer(w, h, color.RGBA{R: 12, G: 14, B: 22, A: 255})
	bufBars := append([]byte(nil), base...)
	bufNone := append([]byte(nil), base...)
	bufCirc := append([]byte(nil), base...)

	ov.CompositeWithStyle(bufBars, track, af, 0, "bars")
	ov.CompositeWithStyle(bufNone, track, af, 0, "none")
	ov.CompositeWithStyle(bufCirc, track, af, 0, "circular")

	if countChangedPixels(base, bufBars) == 0 {
		t.Fatal("expected bars style to draw")
	}
	if countChangedPixels(base, bufNone) != 0 {
		t.Fatal("expected none style to draw nothing")
	}
	if regionDiff(base, bufCirc, w, 0, 0, w, h/2) == 0 {
		t.Fatal("expected circular style to draw in top half")
	}
}
