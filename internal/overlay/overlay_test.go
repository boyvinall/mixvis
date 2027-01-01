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

func TestCardWidthAdaptsToTrackDetails(t *testing.T) {
	const w, h = 1920, 1080
	tracks := []config.Track{
		{StartSec: 0, Artist: "Orbital", Title: "Doctor?"},
		{StartSec: 60, Artist: "Golden Girls", Title: "Kinetic (Hybrid's Audiopyrotechnix Mix)"},
		{StartSec: 120, Artist: "Artist", Title: "An Extremely Long Track Title That Exceeds The Entire Frame Width Even At Full 1080p Resolution And Must Still Clamp Cleanly With Ellipsis"},
	}

	ov, err := New(w, h, config.OverlayConfig{WaveformStyle: "mirrored_bars", Position: "bottom"}, tracks)
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	layout := computeCardLayout(w, h, "bottom")
	minTotalW := int(math.Ceil(layout.cardW + 2*layout.shadowPad))
	maxTotalW := int(math.Ceil(layout.maxCardW + 2*layout.shadowPad))

	shortW := ov.cards[trackKey(tracks[0])].Bounds().Dx()
	longW := ov.cards[trackKey(tracks[1])].Bounds().Dx()
	hugeW := ov.cards[trackKey(tracks[2])].Bounds().Dx()

	if shortW != minTotalW {
		t.Fatalf("expected short card width %d, got %d", minTotalW, shortW)
	}
	if longW <= minTotalW {
		t.Fatalf("expected long card width > %d to avoid truncation, got %d", minTotalW, longW)
	}
	if longW >= maxTotalW {
		t.Fatalf("expected long card width < %d, got %d", maxTotalW, longW)
	}
	if hugeW != maxTotalW {
		t.Fatalf("expected huge card width clamped to %d, got %d", maxTotalW, hugeW)
	}
}

func TestMirrorSpectrumDropsTopThirdAndMirrors(t *testing.T) {
	w := &waveformRenderer{}
	raw := []float32{1.0, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.0, 0.0, 0.0, 0.0}
	got := w.mirrorSpectrum(raw)
	if len(got) != len(raw) {
		t.Fatalf("expected len %d, got %d", len(raw), len(got))
	}
	// Outer edges must be active (not the dropped zero tail) and symmetric.
	if got[0] != got[len(got)-1] {
		t.Fatalf("expected symmetric edges, got left=%v right=%v", got[0], got[len(got)-1])
	}
	if got[0] <= 0.1 || got[len(got)-1] <= 0.1 {
		t.Fatalf("expected active edge bars after dropping top third, got left=%v right=%v", got[0], got[len(got)-1])
	}
	// Entire output must be left/right symmetric.
	for i := 0; i < len(got)/2; i++ {
		j := len(got) - 1 - i
		if got[i] != got[j] {
			t.Fatalf("expected symmetry at %d/%d: %v != %v", i, j, got[i], got[j])
		}
	}
	// Center bins should hold the lowest (strongest) frequency bin.
	mid := len(got) / 2
	if got[mid-1] != raw[0] || got[mid] != raw[0] {
		t.Fatalf("expected center bins to equal raw[0]=%v, got %v and %v", raw[0], got[mid-1], got[mid])
	}
}

func TestCompositeWithTransition(t *testing.T) {
	modes := []string{
		"dissolve",
		"noise_dissolve",
		"radial",
		"wipe",
		"wipe_vertical",
		"wipe_diagonal",
		"zoom_blur",
		"pixelate",
		"swirl",
		"blinds",
		"clock",
		"clock:3",
	}

	const w, h = 160, 90
	track := config.Track{StartSec: 0, Artist: "DJ Test", Title: "Transition Track"}
	af := audio.FrameData{
		Beat:     0.6,
		Waveform: sampleWaveform(32),
		Spectrum: sampleWaveform(32),
	}
	base := opaqueBuffer(w, h, color.RGBA{R: 10, G: 12, B: 18, A: 255})

	for _, mode := range modes {
		t.Run(mode, func(t *testing.T) {
			ov, err := New(w, h, config.OverlayConfig{WaveformStyle: "line", Position: "bottom"}, []config.Track{track})
			if err != nil {
				t.Fatalf("New: %v", err)
			}

			buf0 := append([]byte(nil), base...)
			bufMid := append([]byte(nil), base...)
			buf1 := append([]byte(nil), base...)

			ov.CompositeWithTransition(buf0, track, af, 0, WaveformTransition{
				FromStyle: "line",
				ToStyle:   "circular",
				Mode:      mode,
				Progress:  0.0,
			})
			ov.CompositeWithTransition(bufMid, track, af, 0, WaveformTransition{
				FromStyle: "line",
				ToStyle:   "circular",
				Mode:      mode,
				Progress:  0.5,
			})
			ov.CompositeWithTransition(buf1, track, af, 0, WaveformTransition{
				FromStyle: "line",
				ToStyle:   "circular",
				Mode:      mode,
				Progress:  1.0,
			})

			// At progress=0.0, line only draws in the bottom half.
			if regionDiff(base, buf0, w, 0, 0, w, h/2) != 0 {
				t.Fatalf("%s p=0.0 expected no top-half changes for line", mode)
			}
			// At progress=1.0, circular draws in both halves.
			if regionDiff(base, buf1, w, 0, 0, w, h/2) == 0 {
				t.Fatalf("%s p=1.0 expected top-half changes for circular", mode)
			}
			// At progress=0.5, output should differ from both endpoints.
			if countChangedPixels(buf0, bufMid) == 0 {
				t.Fatalf("%s p=0.5 expected difference from p=0.0", mode)
			}
			if countChangedPixels(buf1, bufMid) == 0 {
				t.Fatalf("%s p=0.5 expected difference from p=1.0", mode)
			}
			// Secondary state should be promoted seamlessly when transitioning ends.
			bufAfter := append([]byte(nil), base...)
			ov.CompositeWithStyle(bufAfter, track, af, 0, "circular")
			if ov.wave.primary.lastStyle != "circular" {
				t.Fatalf("%s expected primary.lastStyle=circular after promotion, got %q", mode, ov.wave.primary.lastStyle)
			}
		})
	}
}

func TestClockMaskDirection(t *testing.T) {
	// Single spoke at p=0.25 (swept 12 o'clock -> 3 o'clock):
	// upper-right (1:30) should be fully B (1.0), while lower-right (4:30),
	// lower-left (7:30), and upper-left (10:30) should still be A (0.0).
	if got := maskProgress("clock", 0.75, 0.25, 0.25, 0.25, 1); got != 1.0 {
		t.Errorf("1:30 at p=0.25: got %v, want 1.0", got)
	}
	for name, pt := range map[string][2]float64{
		"4:30":  {0.75, 0.75},
		"7:30":  {0.25, 0.75},
		"10:30": {0.25, 0.25},
	} {
		if got := maskProgress("clock", pt[0], pt[1], 0.25, 0.25, 1); got != 0.0 {
			t.Errorf("%s at p=0.25: got %v, want 0.0", name, got)
		}
	}
	// Three spokes at p=0.5 (12->2, 4->6, 8->10 o'clock swept):
	// 1:00, 5:00, and 9:00 should be B (1.0); 3:00, 7:00, and 11:00 should be A (0.0).
	for name, pt := range map[string][2]float64{
		"1:00": {0.7, 0.15},
		"5:00": {0.7, 0.85},
		"9:00": {0.1, 0.5},
	} {
		if got := maskProgress("clock", pt[0], pt[1], 0.5, 0.5, 3); got != 1.0 {
			t.Errorf("clock:3 %s at p=0.5: got %v, want 1.0", name, got)
		}
	}
	for name, pt := range map[string][2]float64{
		"3:00":  {0.9, 0.5},
		"7:00":  {0.3, 0.85},
		"11:00": {0.3, 0.15},
	} {
		if got := maskProgress("clock", pt[0], pt[1], 0.5, 0.5, 3); got != 0.0 {
			t.Errorf("clock:3 %s at p=0.5: got %v, want 0.0", name, got)
		}
	}
	// Endpoints and exact center must be 0.0 at p=0 and 1.0 at p=1.
	for _, spokes := range []int{1, 3} {
		for _, pt := range [][2]float64{{0.5, 0.5}, {0.5, 0.1}, {0.9, 0.5}, {0.1, 0.5}} {
			if got := maskProgress("clock", pt[0], pt[1], 0.0, 0.0, spokes); got != 0.0 {
				t.Errorf("spokes=%d point %v at p=0: got %v, want 0.0", spokes, pt, got)
			}
			if got := maskProgress("clock", pt[0], pt[1], 1.0, 1.0, spokes); got != 1.0 {
				t.Errorf("spokes=%d point %v at p=1: got %v, want 1.0", spokes, pt, got)
			}
		}
	}
}
