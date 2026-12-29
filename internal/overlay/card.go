package overlay

import (
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"math"
	"os"
	"strings"

	"github.com/gogpu/gg"
	"github.com/gogpu/gg/text"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goregular"
	_ "golang.org/x/image/webp"

	"mixvis/internal/config"
)

type cardFonts struct {
	titleSource  *text.FontSource
	artistSource *text.FontSource
	titleFace    text.Face
	artistFace   text.Face
}

func (f *cardFonts) close() {
	if f.titleSource != nil {
		_ = f.titleSource.Close()
	}
	if f.artistSource != nil && f.artistSource != f.titleSource {
		_ = f.artistSource.Close()
	}
}

func loadFonts(fontPath string, scale float64) (*cardFonts, error) {
	titleSize := math.Max(10, 28*scale)
	artistSize := math.Max(8, 20*scale)

	if fontPath != "" {
		src, err := text.NewFontSourceFromFile(fontPath)
		if err != nil {
			return nil, fmt.Errorf("load font %q: %w", fontPath, err)
		}
		return &cardFonts{
			titleSource:  src,
			artistSource: src,
			titleFace:    src.Face(titleSize),
			artistFace:   src.Face(artistSize),
		}, nil
	}

	titleSrc, err := text.NewFontSource(gobold.TTF)
	if err != nil {
		return nil, fmt.Errorf("load default bold font: %w", err)
	}
	artistSrc, err := text.NewFontSource(goregular.TTF)
	if err != nil {
		_ = titleSrc.Close()
		return nil, fmt.Errorf("load default regular font: %w", err)
	}
	return &cardFonts{
		titleSource:  titleSrc,
		artistSource: artistSrc,
		titleFace:    titleSrc.Face(titleSize),
		artistFace:   artistSrc.Face(artistSize),
	}, nil
}

// cardLayout holds resolution-scaled dimensions for track cards.
type cardLayout struct {
	scale     float64
	shadowPad float64
	cardW     float64
	maxCardW  float64
	cardH     float64
	cardR     float64
	artSize   float64
	artPad    float64
	artR      float64
	textGap   float64
	posX      int
	posY      int
}

func computeCardLayout(frameW, frameH int, position string) cardLayout {
	scale := float64(frameH) / 1080.0
	if scale < 0.25 {
		scale = 0.25
	}

	shadowPad := math.Round(24 * scale)
	artSize := math.Round(96 * scale)
	artPad := math.Round(16 * scale)
	cardH := artSize + 2*artPad
	marginX := math.Round(48 * scale)
	maxCardW := float64(frameW) - 2*marginX
	if maxCardW < cardH+40*scale {
		maxCardW = math.Max(cardH, float64(frameW)-2*shadowPad)
	}
	cardW := math.Min(math.Round(560*scale), maxCardW)

	waveBand := waveformBandHeight(frameH, scale)
	marginY := math.Round(24 * scale)

	posX := int(marginX - shadowPad)
	var posY int
	if position == "top" {
		posY = int(waveBand + marginY - shadowPad)
	} else {
		posY = int(float64(frameH) - waveBand - marginY - cardH - shadowPad)
	}

	return cardLayout{
		scale:     scale,
		shadowPad: shadowPad,
		cardW:     cardW,
		maxCardW:  maxCardW,
		cardH:     cardH,
		cardR:     18 * scale,
		artSize:   artSize,
		artPad:    artPad,
		artR:      12 * scale,
		textGap:   20 * scale,
		posX:      posX,
		posY:      posY,
	}
}

// renderCard renders a single track card into a premultiplied *image.RGBA with
// rounded album art (or fallback placeholder), layered drop shadow, and typography.
func renderCard(layout cardLayout, track config.Track, fonts *cardFonts) *image.RGBA {
	title := strings.TrimSpace(track.Title)
	if title == "" {
		title = "Untitled Track"
	}
	artist := strings.TrimSpace(track.Artist)

	cardW := measureCardWidth(layout, title, artist, fonts)
	totalW := int(math.Ceil(cardW + 2*layout.shadowPad))
	totalH := int(math.Ceil(layout.cardH + 2*layout.shadowPad))

	dc := gg.NewContext(totalW, totalH)
	defer func() { _ = dc.Close() }()

	cx := layout.shadowPad
	cy := layout.shadowPad

	// Layered soft drop shadow behind the card.
	drawSoftShadow(dc, cx, cy, cardW, layout.cardH, layout.cardR, layout.scale)

	// Frosted dark translucent card background.
	dc.DrawRoundedRectangle(cx, cy, cardW, layout.cardH, layout.cardR)
	dc.SetRGBA(0.05, 0.06, 0.10, 0.78)
	_ = dc.Fill()

	// Subtle crisp highlight border.
	dc.DrawRoundedRectangle(cx+0.5, cy+0.5, cardW-1, layout.cardH-1, layout.cardR)
	dc.SetRGBA(1.0, 1.0, 1.0, 0.16)
	dc.SetLineWidth(math.Max(1.0, 1.5*layout.scale))
	_ = dc.Stroke()

	// Subtle vertical accent bar along the left inside edge of the text area.
	artX := cx + layout.artPad
	artY := cy + layout.artPad
	artSizeI := int(math.Round(layout.artSize))
	if artSizeI < 1 {
		artSizeI = 1
	}

	// Draw soft shadow behind album art tile.
	drawSoftShadow(dc, artX, artY, layout.artSize, layout.artSize, layout.artR, layout.scale*0.65)

	artImg := loadCoverArt(track.Art, artSizeI)
	artBuf := gg.ImageBufFromImage(artImg)
	dc.DrawImageRounded(artBuf, artX, artY, layout.artR)

	// Thin inner border around album art.
	dc.DrawRoundedRectangle(artX, artY, layout.artSize, layout.artSize, layout.artR)
	dc.SetRGBA(1.0, 1.0, 1.0, 0.18)
	dc.SetLineWidth(math.Max(1.0, 1.0*layout.scale))
	_ = dc.Stroke()

	// Text area to the right of the album art.
	textX := artX + layout.artSize + layout.textGap
	maxTextW := cx + cardW - layout.artPad - textX
	if maxTextW < 20 {
		maxTextW = 20
	}

	centerY := cy + layout.cardH/2

	// Title line (bold white).
	dc.SetFont(fonts.titleFace)
	title = truncateText(dc, title, maxTextW)
	_, titleH := dc.MeasureString(title)

	if artist != "" {
		dc.SetFont(fonts.artistFace)
		artist = truncateText(dc, artist, maxTextW)
		_, artistH := dc.MeasureString(artist)

		lineGap := 8 * layout.scale
		totalTextH := titleH + lineGap + artistH
		titleY := centerY - totalTextH/2 + titleH*0.82
		artistY := titleY + lineGap + artistH*0.82

		dc.SetFont(fonts.titleFace)
		dc.SetRGBA(1.0, 1.0, 1.0, 0.98)
		dc.DrawString(title, textX, titleY)

		dc.SetFont(fonts.artistFace)
		dc.SetRGBA(0.76, 0.82, 0.90, 0.90)
		dc.DrawString(artist, textX, artistY)
	} else {
		dc.SetFont(fonts.titleFace)
		dc.SetRGBA(1.0, 1.0, 1.0, 0.98)
		dc.DrawString(title, textX, centerY+titleH*0.32)
	}

	// Copy pixels out of gg.Context into an independent *image.RGBA.
	src := dc.Image()
	bounds := src.Bounds()
	out := image.NewRGBA(image.Rect(0, 0, bounds.Dx(), bounds.Dy()))
	if rgba, ok := src.(*image.RGBA); ok {
		copy(out.Pix, rgba.Pix)
		return out
	}
	for y := 0; y < bounds.Dy(); y++ {
		for x := 0; x < bounds.Dx(); x++ {
			out.Set(x, y, src.At(bounds.Min.X+x, bounds.Min.Y+y))
		}
	}
	return out
}

func drawSoftShadow(dc *gg.Context, x, y, w, h, r, scale float64) {
	const layers = 6
	maxSpread := 14.0 * scale
	offsetY := 4.0 * scale
	for i := layers; i >= 1; i-- {
		t := float64(i) / layers
		spread := maxSpread * t
		alpha := 0.055 * (1.0 - t*0.55)
		dc.DrawRoundedRectangle(x-spread, y-spread*0.6+offsetY, w+2*spread, h+2*spread, r+spread*0.6)
		dc.SetRGBA(0, 0, 0, alpha)
		_ = dc.Fill()
	}
}

func measureCardWidth(layout cardLayout, title, artist string, fonts *cardFonts) float64 {
	mc := gg.NewContext(1, 1)
	defer func() { _ = mc.Close() }()

	mc.SetFont(fonts.titleFace)
	titleW, _ := mc.MeasureString(title)

	var artistW float64
	if artist != "" {
		mc.SetFont(fonts.artistFace)
		artistW, _ = mc.MeasureString(artist)
	}

	textW := math.Max(titleW, artistW)
	chromeW := layout.artPad + layout.artSize + layout.textGap + layout.artPad
	desiredW := math.Ceil(chromeW + textW + 4*layout.scale)
	if desiredW < layout.cardW {
		return layout.cardW
	}
	if desiredW > layout.maxCardW {
		return layout.maxCardW
	}
	return desiredW
}

func truncateText(dc *gg.Context, s string, maxW float64) string {
	w, _ := dc.MeasureString(s)
	if w <= maxW {
		return s
	}
	const ellipsis = "…"
	runes := []rune(s)
	for len(runes) > 0 {
		runes = runes[:len(runes)-1]
		cand := strings.TrimSpace(string(runes)) + ellipsis
		if cw, _ := dc.MeasureString(cand); cw <= maxW {
			return cand
		}
	}
	return ellipsis
}

// loadCoverArt loads, center-crops to a square, and resizes a cover image to size x size.
// If path is empty or cannot be decoded, a clean gradient placeholder is generated.
func loadCoverArt(path string, size int) *image.RGBA {
	if path != "" {
		f, err := os.Open(path)
		if err == nil {
			img, _, decErr := image.Decode(f)
			_ = f.Close()
			if decErr == nil && img != nil && img.Bounds().Dx() > 0 && img.Bounds().Dy() > 0 {
				return cropAndScaleSquare(img, size)
			}
		}
	}
	return makePlaceholderArt(size)
}

func cropAndScaleSquare(src image.Image, size int) *image.RGBA {
	b := src.Bounds()
	sw, sh := b.Dx(), b.Dy()
	side := sw
	if sh < side {
		side = sh
	}
	offX := b.Min.X + (sw-side)/2
	offY := b.Min.Y + (sh-side)/2

	dst := image.NewRGBA(image.Rect(0, 0, size, size))
	scale := float64(side) / float64(size)

	for y := 0; y < size; y++ {
		sy := float64(offY) + (float64(y)+0.5)*scale - 0.5
		y0 := int(math.Floor(sy))
		y1 := y0 + 1
		fy := sy - float64(y0)
		y0 = clampInt(y0, offY, offY+side-1)
		y1 = clampInt(y1, offY, offY+side-1)

		for x := 0; x < size; x++ {
			sx := float64(offX) + (float64(x)+0.5)*scale - 0.5
			x0 := int(math.Floor(sx))
			x1 := x0 + 1
			fx := sx - float64(x0)
			x0 = clampInt(x0, offX, offX+side-1)
			x1 = clampInt(x1, offX, offX+side-1)

			r00, g00, b00, a00 := src.At(x0, y0).RGBA()
			r10, g10, b10, a10 := src.At(x1, y0).RGBA()
			r01, g01, b01, a01 := src.At(x0, y1).RGBA()
			r11, g11, b11, a11 := src.At(x1, y1).RGBA()

			r := bilerp(r00, r10, r01, r11, fx, fy)
			g := bilerp(g00, g10, g01, g11, fx, fy)
			bl := bilerp(b00, b10, b01, b11, fx, fy)
			a := bilerp(a00, a10, a01, a11, fx, fy)

			o := dst.PixOffset(x, y)
			dst.Pix[o+0] = byte(r >> 8)
			dst.Pix[o+1] = byte(g >> 8)
			dst.Pix[o+2] = byte(bl >> 8)
			dst.Pix[o+3] = byte(a >> 8)
		}
	}
	return dst
}

func makePlaceholderArt(size int) *image.RGBA {
	dc := gg.NewContext(size, size)
	defer func() { _ = dc.Close() }()

	// Diagonal neon-slate gradient.
	grad := gg.NewLinearGradientBrush(0, 0, float64(size), float64(size))
	grad.AddColorStop(0.0, gg.RGB(0.10, 0.16, 0.30))
	grad.AddColorStop(0.5, gg.RGB(0.24, 0.14, 0.38))
	grad.AddColorStop(1.0, gg.RGB(0.06, 0.36, 0.46))
	dc.SetFillBrush(grad)
	dc.DrawRectangle(0, 0, float64(size), float64(size))
	_ = dc.Fill()

	// Minimalist vinyl disc emblem.
	cx := float64(size) / 2
	cy := float64(size) / 2
	rOuter := float64(size) * 0.34
	dc.DrawCircle(cx, cy, rOuter)
	dc.SetRGBA(0.04, 0.05, 0.08, 0.55)
	_ = dc.Fill()

	dc.DrawCircle(cx, cy, rOuter*0.72)
	dc.SetRGBA(1, 1, 1, 0.18)
	dc.SetLineWidth(math.Max(1, float64(size)*0.02))
	_ = dc.Stroke()

	dc.DrawCircle(cx, cy, rOuter*0.26)
	dc.SetRGBA(0.32, 0.88, 0.96, 0.85)
	_ = dc.Fill()

	dc.DrawCircle(cx, cy, rOuter*0.10)
	dc.SetRGBA(0.06, 0.08, 0.12, 0.95)
	_ = dc.Fill()

	out := image.NewRGBA(image.Rect(0, 0, size, size))
	if rgba, ok := dc.Image().(*image.RGBA); ok {
		copy(out.Pix, rgba.Pix)
	}
	return out
}

func bilerp(c00, c10, c01, c11 uint32, fx, fy float64) uint32 {
	top := float64(c00)*(1-fx) + float64(c10)*fx
	bot := float64(c01)*(1-fx) + float64(c11)*fx
	v := top*(1-fy) + bot*fy
	if v < 0 {
		return 0
	}
	if v > 65535 {
		return 65535
	}
	return uint32(v)
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}
