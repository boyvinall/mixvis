package overlay

import (
	"math"

	"github.com/gogpu/gg"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

const (
	waveAttack = 0.55
	waveDecay  = 0.82
	peakDecay  = 0.94
)

type waveformRenderer struct {
	width     int
	height    int
	scale     float64
	style     string
	lastStyle string
	pos       string
	smooth    []float64
	peaks     []float64
}

func newWaveformRenderer(width, height int, cfg config.OverlayConfig) *waveformRenderer {
	scale := float64(height) / 1080.0
	if scale < 0.25 {
		scale = 0.25
	}
	return &waveformRenderer{
		width:  width,
		height: height,
		scale:  scale,
		style:  cfg.WaveformStyle,
		pos:    cfg.Position,
	}
}

func waveformBandHeight(frameH int, scale float64) float64 {
	return math.Min(math.Round(116*scale), float64(frameH)*0.22)
}

func (w *waveformRenderer) ensureLen(n int) {
	if len(w.smooth) != n {
		w.smooth = make([]float64, n)
		w.peaks = make([]float64, n)
	}
}

func (w *waveformRenderer) update(raw []float32) {
	n := len(raw)
	w.ensureLen(n)
	for i := 0; i < n; i++ {
		v := clamp01(float64(raw[i]))
		if v > w.smooth[i] {
			w.smooth[i] += waveAttack * (v - w.smooth[i])
		} else {
			w.smooth[i] *= waveDecay
			if v > w.smooth[i] {
				w.smooth[i] = v
			}
		}
		if w.smooth[i] >= w.peaks[i] {
			w.peaks[i] = w.smooth[i]
		} else {
			w.peaks[i] = math.Max(w.smooth[i], w.peaks[i]*peakDecay)
		}
	}
}

func (w *waveformRenderer) draw(rgba []byte, af audio.FrameData, style string) {
	if style == "" {
		style = w.style
	}
	if style != w.lastStyle {
		w.smooth = nil
		w.peaks = nil
		w.lastStyle = style
	}
	if style == "none" {
		return
	}

	raw := af.Waveform
	if style == "spectrum" {
		raw = af.Spectrum
	}
	if len(raw) == 0 {
		return
	}
	w.update(raw)

	pm := gg.NewPixmapFromBuffer(rgba, w.width, w.height)
	dc := gg.NewContextForPixmap(pm)
	defer func() { _ = dc.Close() }()

	bandH := waveformBandHeight(w.height, w.scale)
	edgePad := math.Round(24 * w.scale)
	var centerY float64
	if w.pos == "top" {
		centerY = edgePad + bandH/2
	} else {
		centerY = float64(w.height) - edgePad - bandH/2
	}

	marginX := math.Round(48 * w.scale)
	spanW := float64(w.width) - 2*marginX
	if spanW < 40 {
		marginX = 0
		spanW = float64(w.width)
	}
	maxHalfH := bandH * 0.46

	switch style {
	case "line":
		w.drawLine(dc, marginX, spanW, centerY, maxHalfH, af.Beat)
	case "bars", "spectrum":
		w.drawSingleSidedBars(dc, marginX, spanW, edgePad, bandH, af.Beat)
	case "circular":
		w.drawCircular(dc, af.Beat)
	default:
		w.drawMirroredBars(dc, marginX, spanW, centerY, maxHalfH, af.Beat)
	}
}

func (w *waveformRenderer) drawMirroredBars(dc *gg.Context, startX, spanW, centerY, maxHalfH, beat float64) {
	n := len(w.smooth)
	if n == 0 {
		return
	}

	slotW := spanW / float64(n)
	barW := math.Max(2.0*w.scale, slotW*0.58)
	minHalfH := math.Max(1.5*w.scale, 2.5*w.scale)
	glowBoost := 1.0 + 0.18*clamp01(beat)
	barR := barW * 0.48

	// Soft subtle baseline.
	dc.SetRGBA(1.0, 1.0, 1.0, 0.12)
	dc.SetLineWidth(math.Max(1.0, 1.2*w.scale))
	dc.DrawLine(startX, centerY, startX+spanW, centerY)
	_ = dc.Stroke()

	// Glow pass (slightly wider, low alpha).
	glowExpand := 3.0 * w.scale
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, w.smooth[i])
		halfH := math.Max(minHalfH, w.smooth[i]*maxHalfH*glowBoost)
		x := startX + (float64(i)+0.5)*slotW - barW/2

		dc.DrawRoundedRectangle(x-glowExpand, centerY-halfH-glowExpand*0.6, barW+2*glowExpand, 2*halfH+glowExpand*1.2, barR+glowExpand)
		dc.SetRGBA(r, g, b, 0.16+0.12*w.smooth[i])
		_ = dc.Fill()
	}

	// Crisp foreground bars.
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, w.smooth[i])
		halfH := math.Max(minHalfH, w.smooth[i]*maxHalfH*glowBoost)
		x := startX + (float64(i)+0.5)*slotW - barW/2

		dc.DrawRoundedRectangle(x, centerY-halfH, barW, 2*halfH, barR)
		dc.SetRGBA(r, g, b, 0.88)
		_ = dc.Fill()

		// Peak caps above/below the mirrored bar when energy is noticeable.
		if w.peaks[i] > w.smooth[i]+0.04 && w.peaks[i] > 0.1 {
			peakH := w.peaks[i] * maxHalfH * glowBoost
			capH := math.Max(1.5, 2.5*w.scale)
			dc.SetRGBA(1.0, 1.0, 1.0, 0.65)
			dc.DrawRoundedRectangle(x, centerY-peakH-capH, barW, capH, capH*0.5)
			_ = dc.Fill()
			dc.DrawRoundedRectangle(x, centerY+peakH, barW, capH, capH*0.5)
			_ = dc.Fill()
		}
	}
}

func (w *waveformRenderer) drawLine(dc *gg.Context, startX, spanW, centerY, maxHalfH, beat float64) {
	n := len(w.smooth)
	if n < 2 {
		return
	}

	glowBoost := 1.0 + 0.16*clamp01(beat)
	stepX := spanW / float64(n-1)

	buildWavePath := func(sign float64) {
		dc.ClearPath()
		for i := 0; i < n; i++ {
			x := startX + float64(i)*stepX
			y := centerY + sign*w.smooth[i]*maxHalfH*glowBoost
			if i == 0 {
				dc.MoveTo(x, y)
			} else {
				dc.LineTo(x, y)
			}
		}
	}

	lineGrad := gg.NewLinearGradientBrush(startX, centerY, startX+spanW, centerY)
	lineGrad.AddColorStop(0.0, gg.RGBA2(0.18, 0.90, 1.00, 0.95))
	lineGrad.AddColorStop(0.5, gg.RGBA2(0.60, 0.46, 1.00, 0.95))
	lineGrad.AddColorStop(1.0, gg.RGBA2(1.00, 0.30, 0.72, 0.95))

	// Subtle baseline.
	dc.SetRGBA(1.0, 1.0, 1.0, 0.14)
	dc.SetLineWidth(math.Max(1.0, 1.2*w.scale))
	dc.DrawLine(startX, centerY, startX+spanW, centerY)
	_ = dc.Stroke()

	// Translucent filled mirrored envelope.
	dc.ClearPath()
	for i := 0; i < n; i++ {
		x := startX + float64(i)*stepX
		y := centerY - w.smooth[i]*maxHalfH*glowBoost
		if i == 0 {
			dc.MoveTo(x, y)
		} else {
			dc.LineTo(x, y)
		}
	}
	for i := n - 1; i >= 0; i-- {
		x := startX + float64(i)*stepX
		y := centerY + w.smooth[i]*maxHalfH*glowBoost
		dc.LineTo(x, y)
	}
	dc.ClosePath()
	fillGrad := gg.NewLinearGradientBrush(startX, centerY, startX+spanW, centerY)
	fillGrad.AddColorStop(0.0, gg.RGBA2(0.18, 0.90, 1.00, 0.22))
	fillGrad.AddColorStop(0.5, gg.RGBA2(0.60, 0.46, 1.00, 0.22))
	fillGrad.AddColorStop(1.0, gg.RGBA2(1.00, 0.30, 0.72, 0.22))
	dc.SetFillBrush(fillGrad)
	_ = dc.Fill()

	// Upper & lower strokes.
	dc.SetLineCap(gg.LineCapRound)
	dc.SetLineJoin(gg.LineJoinRound)
	for _, sign := range []float64{-1, 1} {
		// Soft translucent outer line pass.
		buildWavePath(sign)
		dc.SetRGBA(0.45, 0.75, 1.0, 0.25)
		dc.SetLineWidth(math.Max(2.5, 4.5*w.scale))
		_ = dc.Stroke()

		// Crisp core line.
		buildWavePath(sign)
		dc.SetStrokeBrush(lineGrad)
		dc.SetLineWidth(math.Max(1.5, 2.4*w.scale))
		_ = dc.Stroke()
	}
}

// drawSingleSidedBars renders bars anchored to the bottom edge (growing upward)
// or top edge (growing downward) when position is "top".
func (w *waveformRenderer) drawSingleSidedBars(dc *gg.Context, startX, spanW, edgePad, bandH, beat float64) {
	n := len(w.smooth)
	if n == 0 {
		return
	}

	slotW := spanW / float64(n)
	barW := math.Max(2.0*w.scale, slotW*0.58)
	minH := math.Max(2.0*w.scale, 4.0*w.scale)
	maxH := bandH * 0.92
	glowBoost := 1.0 + 0.16*clamp01(beat)
	barR := barW * 0.45

	var baseY, dir float64
	if w.pos == "top" {
		baseY = edgePad
		dir = 1.0
	} else {
		baseY = float64(w.height) - edgePad
		dir = -1.0
	}

	// Subtle baseline.
	dc.SetRGBA(1.0, 1.0, 1.0, 0.16)
	dc.SetLineWidth(math.Max(1.0, 1.2*w.scale))
	dc.DrawLine(startX, baseY, startX+spanW, baseY)
	_ = dc.Stroke()

	rectY := func(h float64) float64 {
		if dir < 0 {
			return baseY - h
		}
		return baseY
	}

	// Glow pass.
	glowExpand := 3.0 * w.scale
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, w.smooth[i])
		h := math.Min(maxH, math.Max(minH, w.smooth[i]*maxH*glowBoost))
		x := startX + (float64(i)+0.5)*slotW - barW/2

		dc.DrawRoundedRectangle(x-glowExpand, rectY(h)-glowExpand*0.5, barW+2*glowExpand, h+glowExpand, barR+glowExpand)
		dc.SetRGBA(r, g, b, 0.16+0.12*w.smooth[i])
		_ = dc.Fill()
	}

	// Foreground bars and peak caps.
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, w.smooth[i])
		h := math.Min(maxH, math.Max(minH, w.smooth[i]*maxH*glowBoost))
		x := startX + (float64(i)+0.5)*slotW - barW/2

		dc.DrawRoundedRectangle(x, rectY(h), barW, h, barR)
		dc.SetRGBA(r, g, b, 0.90)
		_ = dc.Fill()

		if w.peaks[i] > w.smooth[i]+0.04 && w.peaks[i] > 0.1 {
			peakH := math.Min(maxH, w.peaks[i]*maxH*glowBoost)
			capH := math.Max(1.5, 2.5*w.scale)
			capY := baseY + dir*peakH
			if dir < 0 {
				capY -= capH
			}
			dc.SetRGBA(1.0, 1.0, 1.0, 0.65)
			dc.DrawRoundedRectangle(x, capY, barW, capH, capH*0.5)
			_ = dc.Fill()
		}
	}
}

// drawCircular renders a centered radial ring of reactive bars.
func (w *waveformRenderer) drawCircular(dc *gg.Context, beat float64) {
	n := len(w.smooth)
	if n == 0 {
		return
	}

	cx := float64(w.width) / 2
	cy := float64(w.height) / 2
	minDim := math.Min(float64(w.width), float64(w.height))
	baseR := minDim * 0.24 * (1.0 + 0.04*clamp01(beat))
	maxLen := minDim * 0.16
	minLen := math.Max(2.0*w.scale, 3.5*w.scale)
	glowBoost := 1.0 + 0.18*clamp01(beat)

	circumference := 2.0 * math.Pi * baseR
	barW := math.Max(2.0*w.scale, (circumference/float64(n))*0.52)

	// Subtle baseline ring.
	dc.SetRGBA(1.0, 1.0, 1.0, 0.14)
	dc.SetLineWidth(math.Max(1.0, 1.5*w.scale))
	dc.DrawCircle(cx, cy, baseR)
	_ = dc.Stroke()

	dc.SetLineCap(gg.LineCapRound)
	angleStep := 2.0 * math.Pi / float64(n)
	startAngle := -math.Pi / 2

	// Glow pass.
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, w.smooth[i])
		ang := startAngle + float64(i)*angleStep
		cosA, sinA := math.Cos(ang), math.Sin(ang)
		barLen := math.Max(minLen, w.smooth[i]*maxLen*glowBoost)

		dc.SetRGBA(r, g, b, 0.16+0.12*w.smooth[i])
		dc.SetLineWidth(barW + 6.0*w.scale)
		dc.DrawLine(cx+cosA*baseR, cy+sinA*baseR, cx+cosA*(baseR+barLen), cy+sinA*(baseR+barLen))
		_ = dc.Stroke()
	}

	// Crisp foreground bars and peak ticks.
	capLen := math.Max(2.0, 3.0*w.scale)
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, w.smooth[i])
		ang := startAngle + float64(i)*angleStep
		cosA, sinA := math.Cos(ang), math.Sin(ang)
		barLen := math.Max(minLen, w.smooth[i]*maxLen*glowBoost)

		dc.SetRGBA(r, g, b, 0.90)
		dc.SetLineWidth(barW)
		dc.DrawLine(cx+cosA*baseR, cy+sinA*baseR, cx+cosA*(baseR+barLen), cy+sinA*(baseR+barLen))
		_ = dc.Stroke()

		if w.peaks[i] > w.smooth[i]+0.04 && w.peaks[i] > 0.1 {
			peakR := baseR + w.peaks[i]*maxLen*glowBoost + math.Max(2.0, 3.0*w.scale)
			dc.SetRGBA(1.0, 1.0, 1.0, 0.65)
			dc.SetLineWidth(barW)
			dc.DrawLine(cx+cosA*peakR, cy+sinA*peakR, cx+cosA*(peakR+capLen), cy+sinA*(peakR+capLen))
			_ = dc.Stroke()
		}
	}
}

// waveColor blends cyan -> violet -> magenta across the waveform span and brightens with amplitude.
func waveColor(t, energy float64) (r, g, b float64) {
	if t < 0.5 {
		u := t * 2.0
		r = 0.16 + (0.58-0.16)*u
		g = 0.90 + (0.44-0.90)*u
		b = 1.00
	} else {
		u := (t - 0.5) * 2.0
		r = 0.58 + (1.00-0.58)*u
		g = 0.44 + (0.28-0.44)*u
		b = 1.00 + (0.72-1.00)*u
	}
	boost := 0.14 * clamp01(energy)
	return clamp01(r + boost), clamp01(g + boost), clamp01(b + boost)
}
