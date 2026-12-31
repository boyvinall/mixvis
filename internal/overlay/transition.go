package overlay

import (
	"math"

	"mixvis/internal/config"
)

const tau = 2.0 * math.Pi

// blendWaveformBuffers blends two transparent premultiplied RGBA waveform layers
// (bufA -> bufB) onto dst using the same transition math as shaders/dissolve.frag.
func blendWaveformBuffers(dst, bufA, bufB []byte, w, h int, mode string, p float64) {
	baseMode, count, err := config.ParseTransition(mode)
	if err != nil {
		baseMode, count = mode, 1
	}
	p = clamp01(p)
	baseT := smoothstep(0, 1, p)
	invW := 1.0 / float64(w)
	invH := 1.0 / float64(h)
	mid := math.Sin(p * math.Pi)

	switch baseMode {
	case "zoom_blur":
		for y := 0; y < h; y++ {
			uvY := (float64(y) + 0.5) * invH
			cY := uvY - 0.5
			row := y * w * 4
			for x := 0; x < w; x++ {
				uvX := (float64(x) + 0.5) * invW
				cX := uvX - 0.5
				baseAX := 0.5 + cX*(1.0-0.35*p)
				baseAY := 0.5 + cY*(1.0-0.35*p)
				baseBX := 0.5 + cX*(1.0+0.35*(1.0-p))
				baseBY := 0.5 + cY*(1.0+0.35*(1.0-p))

				var ar, ag, ab, aa float64
				var br, bg, bb, ba float64
				for i := 0; i < 5; i++ {
					k := (float64(i) / 4.0) * 0.14 * mid
					r, g, b, a := samplePremul(bufA, w, h, 0.5+(baseAX-0.5)*(1.0-k), 0.5+(baseAY-0.5)*(1.0-k))
					ar += r
					ag += g
					ab += b
					aa += a
					r, g, b, a = samplePremul(bufB, w, h, 0.5+(baseBX-0.5)*(1.0+k), 0.5+(baseBY-0.5)*(1.0+k))
					br += r
					bg += g
					bb += b
					ba += a
				}
				aa *= 0.2
				ba *= 0.2
				a := aa*(1-baseT) + ba*baseT
				if a <= 0 {
					continue
				}
				o := row + x*4
				invA := 1.0 - a*(1.0/255.0)
				dst[o+0] = toByte((ar*0.2)*(1-baseT) + (br*0.2)*baseT + float64(dst[o+0])*invA)
				dst[o+1] = toByte((ag*0.2)*(1-baseT) + (bg*0.2)*baseT + float64(dst[o+1])*invA)
				dst[o+2] = toByte((ab*0.2)*(1-baseT) + (bb*0.2)*baseT + float64(dst[o+2])*invA)
				dst[o+3] = 255
			}
		}

	case "pixelate":
		cells := 320.0 + (18.0-320.0)*(mid*mid)
		usePix := mid >= 0.01
		for y := 0; y < h; y++ {
			uvY := (float64(y) + 0.5) * invH
			sY := uvY
			if usePix {
				sY = (math.Floor(uvY*cells) + 0.5) / cells
			}
			row := y * w * 4
			for x := 0; x < w; x++ {
				uvX := (float64(x) + 0.5) * invW
				sX := uvX
				if usePix {
					sX = (math.Floor(uvX*cells) + 0.5) / cells
				}
				ar, ag, ab, aa := samplePremul(bufA, w, h, sX, sY)
				br, bg, bb, ba := samplePremul(bufB, w, h, sX, sY)
				if aa == 0 && ba == 0 {
					continue
				}
				o := row + x*4
				compositePremulMix(dst, o, ar, ag, ab, aa, br, bg, bb, ba, baseT)
			}
		}

	case "swirl":
		for y := 0; y < h; y++ {
			uvY := (float64(y) + 0.5) * invH
			cY := uvY - 0.5
			row := y * w * 4
			for x := 0; x < w; x++ {
				uvX := (float64(x) + 0.5) * invW
				cX := uvX - 0.5
				r := math.Hypot(cX, cY)
				twist := mid * (1.0 - smoothstep(0.0, 0.85, r)) * tau * 0.55
				cosT, sinT := math.Cos(twist), math.Sin(twist)
				// Match GLSL mat2(c, -s, s, c) * vec2(cX, cY) (column-major).
				ax := 0.5 + (cosT*cX + sinT*cY)
				ay := 0.5 + (-sinT*cX + cosT*cY)
				bx := 0.5 + (cosT*cX - sinT*cY)
				by := 0.5 + (sinT*cX + cosT*cY)
				ar, ag, ab, aa := samplePremul(bufA, w, h, ax, ay)
				br, bg, bb, ba := samplePremul(bufB, w, h, bx, by)
				if aa == 0 && ba == 0 {
					continue
				}
				o := row + x*4
				compositePremulMix(dst, o, ar, ag, ab, aa, br, bg, bb, ba, baseT)
			}
		}

	default:
		for y := 0; y < h; y++ {
			uvY := (float64(y) + 0.5) * invH
			row := y * w * 4
			for x := 0; x < w; x++ {
				o := row + x*4
				aa := float64(bufA[o+3])
				ba := float64(bufB[o+3])
				if aa == 0 && ba == 0 {
					continue
				}
				uvX := (float64(x) + 0.5) * invW
				t := maskProgress(baseMode, uvX, uvY, p, baseT, count)
				compositePremulMix(
					dst, o,
					float64(bufA[o+0]), float64(bufA[o+1]), float64(bufA[o+2]), aa,
					float64(bufB[o+0]), float64(bufB[o+1]), float64(bufB[o+2]), ba,
					t,
				)
			}
		}
	}
}

func compositePremulMix(dst []byte, o int, ar, ag, ab, aa, br, bg, bb, ba, t float64) {
	invT := 1.0 - t
	a := aa*invT + ba*t
	if a <= 0 {
		return
	}
	invA := 1.0 - a*(1.0/255.0)
	dst[o+0] = toByte(ar*invT + br*t + float64(dst[o+0])*invA)
	dst[o+1] = toByte(ag*invT + bg*t + float64(dst[o+1])*invA)
	dst[o+2] = toByte(ab*invT + bb*t + float64(dst[o+2])*invA)
	dst[o+3] = 255
}

func samplePremul(buf []byte, w, h int, uvX, uvY float64) (r, g, b, a float64) {
	uvX = clamp01(uvX)
	uvY = clamp01(uvY)
	ix := int(uvX * float64(w-1))
	iy := int(uvY * float64(h-1))
	o := (iy*w + ix) * 4
	return float64(buf[o+0]), float64(buf[o+1]), float64(buf[o+2]), float64(buf[o+3])
}

func maskProgress(mode string, uvX, uvY, p, baseT float64, count int) float64 {
	switch mode {
	case "noise_dissolve":
		n := valueNoise2D(uvX*10.0, uvY*10.0)*0.65 + valueNoise2D(uvX*28.0, uvY*28.0)*0.35
		const edge = 0.10
		return smoothstep(n-edge, n+edge, p*(1.0+2.0*edge)-edge)
	case "radial":
		dist := math.Hypot(uvX-0.5, uvY-0.5) / 0.70710678
		const edge = 0.12
		return smoothstep(dist-edge, dist+edge, p*(1.0+2.0*edge)-edge)
	case "wipe":
		const edge = 0.12
		return smoothstep(uvX-edge, uvX+edge, p*(1.0+2.0*edge)-edge)
	case "wipe_vertical":
		const edge = 0.12
		return smoothstep(uvY-edge, uvY+edge, p*(1.0+2.0*edge)-edge)
	case "wipe_diagonal":
		diag := (uvX + uvY) * 0.5
		const edge = 0.12
		return smoothstep(diag-edge, diag+edge, p*(1.0+2.0*edge)-edge)
	case "blinds":
		slat := uvY*8.0 - math.Floor(uvY*8.0)
		const edge = 0.08
		return smoothstep(slat-edge, slat+edge, p*(1.0+2.0*edge)-edge)
	case "clock":
		dx, dy := uvX-0.5, uvY-0.5
		angle := 0.0
		if dx != 0 || dy != 0 {
			angle = fract(math.Atan2(dx, -dy)/tau + 1.0)
		}
		spokes := float64(count)
		if spokes < 1 {
			spokes = 1
		}
		sector := fract(angle * spokes)
		edge := math.Min(0.02*spokes, 0.15)
		return smoothstep(sector-edge, sector+edge, p*(1.0+2.0*edge)-edge)
	default:
		return baseT
	}
}

func smoothstep(edge0, edge1, x float64) float64 {
	t := clamp01((x - edge0) / (edge1 - edge0))
	return t * t * (3.0 - 2.0*t)
}

func fract(x float64) float64 {
	return x - math.Floor(x)
}

func hash21(px, py float64) float64 {
	px = fract(px * 123.34)
	py = fract(py * 456.21)
	d := px*(px+45.32) + py*(py+45.32)
	px += d
	py += d
	return fract(px * py)
}

func valueNoise2D(px, py float64) float64 {
	ix, iy := math.Floor(px), math.Floor(py)
	fx, fy := px-ix, py-iy
	fx = fx * fx * (3.0 - 2.0*fx)
	fy = fy * fy * (3.0 - 2.0*fy)

	a := hash21(ix, iy)
	b := hash21(ix+1, iy)
	c := hash21(ix, iy+1)
	d := hash21(ix+1, iy+1)

	ab := a + (b-a)*fx
	cd := c + (d-c)*fx
	return ab + (cd-ab)*fy
}
