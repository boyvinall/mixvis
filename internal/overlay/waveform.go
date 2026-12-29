package overlay

import (
	"math"

	"github.com/gogpu/gg"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

const (
	waveAttack     = 0.55
	waveDecay      = 0.82
	peakDecay      = 0.94
	scrollBarCount = 90  // ~1.5s per side at 60 fps, mirrored left/right from center
)

type scrollSample struct {
	amp float64
	r   float64
	g   float64
	b   float64
}

type waveState struct {
	lastStyle  string
	smooth     []float64
	peaks      []float64
	scroll     []scrollSample // Ring buffer of recent frame amplitudes & band colors
	scrollHead int
}

type waveformRenderer struct {
	width     int
	height    int
	scale     float64
	style     string
	pos       string
	primary   waveState
	secondary waveState
	bufA      []byte
	bufB      []byte
	specBuf   []float32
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

func (st *waveState) ensureLen(n int) {
	if len(st.smooth) != n {
		st.smooth = make([]float64, n)
		st.peaks = make([]float64, n)
	}
}

func (st *waveState) update(raw []float32) {
	n := len(raw)
	st.ensureLen(n)
	for i := 0; i < n; i++ {
		v := clamp01(float64(raw[i]))
		if v > st.smooth[i] {
			st.smooth[i] += waveAttack * (v - st.smooth[i])
		} else {
			st.smooth[i] *= waveDecay
			if v > st.smooth[i] {
				st.smooth[i] = v
			}
		}
		if st.smooth[i] >= st.peaks[i] {
			st.peaks[i] = st.smooth[i]
		} else {
			st.peaks[i] = math.Max(st.smooth[i], st.peaks[i]*peakDecay)
		}
	}
}

func (st *waveState) pushScroll(s scrollSample) {
	if len(st.scroll) != scrollBarCount {
		st.scroll = make([]scrollSample, scrollBarCount)
		st.scrollHead = 0
	}
	st.scroll[st.scrollHead] = s
	st.scrollHead = (st.scrollHead + 1) % scrollBarCount
}

func frameScrollSample(af audio.FrameData) scrollSample {
	var peak float64
	for _, v := range af.Waveform {
		if fv := float64(v); fv > peak {
			peak = fv
		}
	}
	amp := clamp01(0.35*af.RMS + 0.65*peak)

	// Blend band colors like a DJ deck RGB waveform:
	// bass -> warm coral/magenta, mid -> electric violet, high -> crisp cyan.
	bass := clamp01(af.Bass)
	mid := clamp01(af.Mid)
	high := clamp01(af.High)
	total := bass + mid + high
	var r, g, b float64
	if total < 1e-4 {
		r, g, b = 0.25, 0.78, 1.0
	} else {
		wb, wm, wh := bass/total, mid/total, high/total
		r = wb*1.00 + wm*0.58 + wh*0.18
		g = wb*0.24 + wm*0.36 + wh*0.92
		b = wb*0.58 + wm*1.00 + wh*1.00
	}
	lift := 0.22 * amp * amp
	return scrollSample{
		amp: amp,
		r:   clamp01(r + lift),
		g:   clamp01(g + lift),
		b:   clamp01(b + lift),
	}
}

func (w *waveformRenderer) draw(rgba []byte, af audio.FrameData, style string) {
	if style == "" {
		style = w.style
	}
	// If the previous frame was a transition targeting this style, promote the
	// already-smoothed secondary state so there is no jump at the handoff.
	if style == w.secondary.lastStyle && style != w.primary.lastStyle {
		w.primary, w.secondary = w.secondary, w.primary
	}
	w.drawOn(rgba, af, style, &w.primary)
}

func (w *waveformRenderer) drawTransition(rgba []byte, af audio.FrameData, fromStyle, toStyle, mode string, progress float64) {
	if fromStyle == "" {
		fromStyle = w.style
	}
	if toStyle == "" {
		toStyle = w.style
	}
	if fromStyle == toStyle {
		w.draw(rgba, af, fromStyle)
		return
	}

	p := clamp01(progress)
	nBytes := w.width * w.height * 4
	if len(w.bufA) < nBytes {
		w.bufA = make([]byte, nBytes)
	} else {
		clear(w.bufA[:nBytes])
	}
	if len(w.bufB) < nBytes {
		w.bufB = make([]byte, nBytes)
	} else {
		clear(w.bufB[:nBytes])
	}

	w.drawOn(w.bufA[:nBytes], af, fromStyle, &w.primary)
	w.drawOn(w.bufB[:nBytes], af, toStyle, &w.secondary)
	blendWaveformBuffers(rgba, w.bufA[:nBytes], w.bufB[:nBytes], w.width, w.height, mode, p)
}

func (w *waveformRenderer) drawOn(rgba []byte, af audio.FrameData, style string, st *waveState) {
	if style == "" {
		style = w.style
	}
	if style != st.lastStyle {
		st.smooth = nil
		st.peaks = nil
		st.scroll = nil
		st.scrollHead = 0
		st.lastStyle = style
	}
	if style == "none" {
		return
	}

	raw := af.Waveform
	if style == "spectrum" {
		raw = w.mirrorSpectrum(af.Spectrum)
	}
	if len(raw) == 0 {
		return
	}
	if style == "mirrored_bars" || (style != "line" && style != "bars" && style != "spectrum" && style != "circular") {
		st.pushScroll(frameScrollSample(af))
	} else {
		st.update(raw)
	}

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
		w.drawLine(dc, st, marginX, spanW, centerY, maxHalfH, af.Beat)
	case "bars", "spectrum":
		w.drawSingleSidedBars(dc, st, marginX, spanW, edgePad, bandH, af.Beat)
	case "circular":
		w.drawCircular(dc, st, af.Beat)
	default:
		w.drawMirroredBars(dc, st, marginX, spanW, centerY, maxHalfH, af.Beat)
	}
}

func (w *waveformRenderer) drawMirroredBars(dc *gg.Context, st *waveState, startX, spanW, centerY, maxHalfH, _ float64) {
	n := len(st.scroll)
	if n == 0 {
		return
	}

	centerX := startX + spanW/2
	halfSpan := spanW / 2
	slotW := halfSpan / float64(n)
	barW := math.Max(1.0, math.Min(4.0*w.scale, slotW*0.36))
	minHalfH := math.Max(1.0, 1.5*w.scale)
	barR := barW * 0.45

	// Soft subtle center baseline.
	dc.SetRGBA(1.0, 1.0, 1.0, 0.14)
	dc.SetLineWidth(math.Max(1.0, 1.1*w.scale))
	dc.DrawLine(startX, centerY, startX+spanW, centerY)
	_ = dc.Stroke()

	// Scroll symmetrically outwards from the center: k=0 is newest (center), k=n-1 is oldest (outer edges).
	for k := 0; k < n; k++ {
		idx := (st.scrollHead - 1 - k + n) % n
		s := st.scroll[idx]
		recency := 1.0 - float64(k)/math.Max(1, float64(n-1)) // 1 (center) -> 0 (edges)
		halfH := math.Max(minHalfH, s.amp*maxHalfH)
		offset := (float64(k) + 0.5) * slotW

		// Per-bar frequency-band color, fading smoothly to transparent at the outer edges.
		fade := math.Pow(recency, 1.6)
		alpha := fade * (0.72 + 0.28*s.amp)

		dc.SetRGBA(s.r, s.g, s.b, clamp01(alpha))
		dc.DrawRoundedRectangle(centerX+offset-barW/2, centerY-halfH, barW, 2*halfH, barR)
		_ = dc.Fill()
		dc.DrawRoundedRectangle(centerX-offset-barW/2, centerY-halfH, barW, 2*halfH, barR)
		_ = dc.Fill()
	}

	// Subtle vertical "now" marker at the center where new samples enter.
	dc.SetRGBA(1.0, 1.0, 1.0, 0.55)
	dc.SetLineWidth(math.Max(1.0, 1.5*w.scale))
	dc.DrawLine(centerX, centerY-maxHalfH*0.95, centerX, centerY+maxHalfH*0.95)
	_ = dc.Stroke()
}

func (w *waveformRenderer) drawLine(dc *gg.Context, st *waveState, startX, spanW, centerY, maxHalfH, beat float64) {
	n := len(st.smooth)
	if n < 2 {
		return
	}

	glowBoost := 1.0 + 0.16*clamp01(beat)
	stepX := spanW / float64(n-1)

	buildWavePath := func(sign float64) {
		dc.ClearPath()
		for i := 0; i < n; i++ {
			x := startX + float64(i)*stepX
			y := centerY + sign*st.smooth[i]*maxHalfH*glowBoost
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
		y := centerY - st.smooth[i]*maxHalfH*glowBoost
		if i == 0 {
			dc.MoveTo(x, y)
		} else {
			dc.LineTo(x, y)
		}
	}
	for i := n - 1; i >= 0; i-- {
		x := startX + float64(i)*stepX
		y := centerY + st.smooth[i]*maxHalfH*glowBoost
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
func (w *waveformRenderer) drawSingleSidedBars(dc *gg.Context, st *waveState, startX, spanW, edgePad, bandH, beat float64) {
	n := len(st.smooth)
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
		r, g, b := waveColor(t, st.smooth[i])
		h := math.Min(maxH, math.Max(minH, st.smooth[i]*maxH*glowBoost))
		x := startX + (float64(i)+0.5)*slotW - barW/2

		dc.DrawRoundedRectangle(x-glowExpand, rectY(h)-glowExpand*0.5, barW+2*glowExpand, h+glowExpand, barR+glowExpand)
		dc.SetRGBA(r, g, b, 0.16+0.12*st.smooth[i])
		_ = dc.Fill()
	}

	// Foreground bars and peak caps.
	for i := 0; i < n; i++ {
		t := float64(i) / math.Max(1, float64(n-1))
		r, g, b := waveColor(t, st.smooth[i])
		h := math.Min(maxH, math.Max(minH, st.smooth[i]*maxH*glowBoost))
		x := startX + (float64(i)+0.5)*slotW - barW/2

		dc.DrawRoundedRectangle(x, rectY(h), barW, h, barR)
		dc.SetRGBA(r, g, b, 0.90)
		_ = dc.Fill()

		if st.peaks[i] > st.smooth[i]+0.04 && st.peaks[i] > 0.1 {
			peakH := math.Min(maxH, st.peaks[i]*maxH*glowBoost)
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
func (w *waveformRenderer) drawCircular(dc *gg.Context, st *waveState, beat float64) {
	n := len(st.smooth)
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
		// Periodic 0 -> 1 -> 0 wrap so bar n-1 meets bar 0 seamlessly at 12 o'clock.
		t := 1.0 - math.Abs(2.0*float64(i)/math.Max(1, float64(n))-1.0)
		r, g, b := waveColor(t, st.smooth[i])
		ang := startAngle + float64(i)*angleStep
		cosA, sinA := math.Cos(ang), math.Sin(ang)
		barLen := math.Max(minLen, st.smooth[i]*maxLen*glowBoost)

		dc.SetRGBA(r, g, b, 0.16+0.12*st.smooth[i])
		dc.SetLineWidth(barW + 6.0*w.scale)
		dc.DrawLine(cx+cosA*baseR, cy+sinA*baseR, cx+cosA*(baseR+barLen), cy+sinA*(baseR+barLen))
		_ = dc.Stroke()
	}

	// Crisp foreground bars and peak ticks.
	capLen := math.Max(2.0, 3.0*w.scale)
	for i := 0; i < n; i++ {
		t := 1.0 - math.Abs(2.0*float64(i)/math.Max(1, float64(n))-1.0)
		r, g, b := waveColor(t, st.smooth[i])
		ang := startAngle + float64(i)*angleStep
		cosA, sinA := math.Cos(ang), math.Sin(ang)
		barLen := math.Max(minLen, st.smooth[i]*maxLen*glowBoost)

		dc.SetRGBA(r, g, b, 0.90)
		dc.SetLineWidth(barW)
		dc.DrawLine(cx+cosA*baseR, cy+sinA*baseR, cx+cosA*(baseR+barLen), cy+sinA*(baseR+barLen))
		_ = dc.Stroke()

		if st.peaks[i] > st.smooth[i]+0.04 && st.peaks[i] > 0.1 {
			peakR := baseR + st.peaks[i]*maxLen*glowBoost + math.Max(2.0, 3.0*w.scale)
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

// mirrorSpectrum drops the mostly-quiet top third of raw spectrum bins and mirrors
// the remaining bins symmetrically left/right around the center (lows in center, highs at edges).
func (w *waveformRenderer) mirrorSpectrum(raw []float32) []float32 {
	n := len(raw)
	if n < 3 {
		return raw
	}
	keep := (n * 2) / 3
	if keep < 2 {
		return raw
	}
	if cap(w.specBuf) < n {
		w.specBuf = make([]float32, n)
	}
	out := w.specBuf[:n]
	half := (n + 1) / 2
	denom := half - 1
	if denom < 1 {
		denom = 1
	}
	for i := 0; i < half; i++ {
		srcIdx := i * (keep - 1) / denom
		v := raw[srcIdx]
		out[half-1-i] = v
		out[n-half+i] = v
	}
	return out
}
