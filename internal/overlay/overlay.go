package overlay

import (
	"fmt"
	"image"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

// Compositor draws 2D overlays (cached album art + track info cards + live waveform)
// directly onto top-left RGBA frame buffers.
type Compositor struct {
	width  int
	height int
	cfg    config.OverlayConfig
	cardX  int
	cardY  int
	cards  map[string]*image.RGBA
	wave   *waveformRenderer
}

// New constructs a Compositor and pre-renders static per-track cards (rounded art, shadow, title/artist).
func New(width, height int, cfg config.OverlayConfig, tracks []config.Track) (*Compositor, error) {
	if width <= 0 || height <= 0 {
		return nil, fmt.Errorf("overlay dimensions must be positive, got %dx%d", width, height)
	}

	layout := computeCardLayout(width, height, cfg.Position)
	fonts, err := loadFonts(cfg.FontPath, layout.scale)
	if err != nil {
		return nil, err
	}
	defer fonts.close()

	cards := make(map[string]*image.RGBA, len(tracks))
	for _, tr := range tracks {
		cards[trackKey(tr)] = renderCard(layout, tr, fonts)
	}

	return &Compositor{
		width:  width,
		height: height,
		cfg:    cfg,
		cardX:  layout.posX,
		cardY:  layout.posY,
		cards:  cards,
		wave:   newWaveformRenderer(width, height, cfg),
	}, nil
}

// Composite blends the active track card (scaled by alpha) and live waveform onto rgba in-place.
// rgba must contain width*height*4 bytes in top-left RGBA order.
func (c *Compositor) Composite(rgba []byte, track config.Track, af audio.FrameData, alpha float64) {
	style := track.WaveformStyle
	if style == "" {
		style = c.cfg.WaveformStyle
	}
	c.CompositeWithStyle(rgba, track, af, alpha, style)
}

// WaveformTransition describes an in-progress transition between two waveform styles.
type WaveformTransition struct {
	FromStyle string
	ToStyle   string
	Mode      string  // Transition mode name matching shader transitions (dissolve, swirl, radial, ...)
	Progress  float64 // 0.0 (all FromStyle) -> 1.0 (all ToStyle)
}

// CompositeWithStyle behaves like Composite but uses the explicitly provided waveform style.
func (c *Compositor) CompositeWithStyle(rgba []byte, track config.Track, af audio.FrameData, alpha float64, style string) {
	if len(rgba) < c.width*c.height*4 {
		return
	}

	// Draw live waveform first so track cards sit cleanly above if they ever approach on tiny frames.
	c.wave.draw(rgba, af, style)

	alpha = clamp01(alpha)
	if alpha <= 0.001 {
		return
	}
	if card, ok := c.cards[trackKey(track)]; ok {
		blitPremulOver(rgba, c.width, c.height, card, c.cardX, c.cardY, alpha)
	}
}

// CompositeWithTransition behaves like Composite but blends between two waveform styles
// using the given transition mode and progress (0..1).
func (c *Compositor) CompositeWithTransition(rgba []byte, track config.Track, af audio.FrameData, alpha float64, tr WaveformTransition) {
	if len(rgba) < c.width*c.height*4 {
		return
	}

	c.wave.drawTransition(rgba, af, tr.FromStyle, tr.ToStyle, tr.Mode, tr.Progress)

	alpha = clamp01(alpha)
	if alpha <= 0.001 {
		return
	}
	if card, ok := c.cards[trackKey(track)]; ok {
		blitPremulOver(rgba, c.width, c.height, card, c.cardX, c.cardY, alpha)
	}
}

// blitPremulOver alpha-blends a premultiplied *image.RGBA card onto a top-left RGBA destination
// buffer scaled by globalAlpha (0..1).
func blitPremulOver(dst []byte, dstW, dstH int, src *image.RGBA, posX, posY int, globalAlpha float64) {
	sb := src.Bounds()
	sw, sh := sb.Dx(), sb.Dy()

	// Clip destination rectangle.
	x0, y0 := posX, posY
	x1, y1 := posX+sw, posY+sh
	if x0 < 0 {
		x0 = 0
	}
	if y0 < 0 {
		y0 = 0
	}
	if x1 > dstW {
		x1 = dstW
	}
	if y1 > dstH {
		y1 = dstH
	}
	if x0 >= x1 || y0 >= y1 {
		return
	}

	ga := globalAlpha
	for y := y0; y < y1; y++ {
		sy := y - posY
		rowDst := y * dstW * 4
		rowSrc := sy * src.Stride
		for x := x0; x < x1; x++ {
			sx := x - posX
			so := rowSrc + sx*4
			sa := float64(src.Pix[so+3]) * (1.0 / 255.0) * ga
			if sa <= 0 {
				continue
			}
			invSA := 1.0 - sa
			do := rowDst + x*4

			dr := float64(src.Pix[so+0])*ga + float64(dst[do+0])*invSA
			dg := float64(src.Pix[so+1])*ga + float64(dst[do+1])*invSA
			db := float64(src.Pix[so+2])*ga + float64(dst[do+2])*invSA

			dst[do+0] = toByte(dr)
			dst[do+1] = toByte(dg)
			dst[do+2] = toByte(db)
			dst[do+3] = 255
		}
	}
}

func trackKey(tr config.Track) string {
	return fmt.Sprintf("%.3f|%s|%s|%s", tr.StartSec, tr.Artist, tr.Title, tr.Art)
}

func clamp01(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

func toByte(v float64) byte {
	if v <= 0 {
		return 0
	}
	if v >= 255 {
		return 255
	}
	return byte(v + 0.5)
}
