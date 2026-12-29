package audio

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os/exec"
)

const (
	sampleRate   = 44100
	fftSize      = 2048
	halfFFT      = fftSize / 2
	waveformBins = 64

	bassLowHz  = 20.0
	bassHighHz = 250.0
	midLowHz   = 250.0
	midHighHz  = 2000.0
	highLowHz  = 2000.0
	highHighHz = 16000.0

	// Time constants in seconds so smoothing behaves consistently across FPS values.
	attackTau    = 0.015
	decayTau     = 0.12
	peakDecayTau = 2.0
	beatDecayTau = 0.15
	beatWindowS  = 0.5
	beatCooldown = 0.20
	beatStdMult  = 1.5
	minPeakFloor = 1e-3
	minFluxFloor = 1e-2

	// Read buffer size in float32 samples (~0.74s at 44.1kHz, 128 KB).
	readChunkSamples = 32768
)

// FrameData holds precomputed audio reactivity metrics aligned to a single video frame.
type FrameData struct {
	Bass      float64   // Smoothed low-frequency energy (20-250 Hz), normalized 0..1
	Mid       float64   // Smoothed mid-frequency energy (250-2000 Hz), normalized 0..1
	High      float64   // Smoothed high-frequency energy (2000-16000 Hz), normalized 0..1
	RMS       float64   // Overall loudness for the frame window, normalized 0..1
	Beat      float64   // Onset / beat impulse envelope (decays smoothly from 1..0)
	RawBass   float64   // Un-normalized low-frequency band RMS (no AGC peak decay)
	RawRMS    float64   // Un-normalized overall window RMS (no AGC peak decay)
	BroadPeak float64   // Brief broad-spectrum onset strength (geometric mean of bass/mid/high flux, 0..1)
	Waveform  []float32 // Downsampled amplitude bars for the overlay waveform
	Spectrum  []float32 // Log-spaced FFT magnitude bins (20-16000 Hz), normalized 0..1
}

// Analyze decodes audioPath via ffmpeg into mono 44.1kHz f32le PCM and precomputes
// one FrameData per video frame at the requested fps.
func Analyze(audioPath string, fps int) ([]FrameData, error) {
	if audioPath == "" {
		return nil, errors.New("audio path is empty")
	}
	if fps <= 0 {
		return nil, fmt.Errorf("fps must be > 0, got %d", fps)
	}

	cmd := exec.Command("ffmpeg",
		"-v", "error",
		"-i", audioPath,
		"-ac", "1",
		"-ar", fmt.Sprintf("%d", sampleRate),
		"-f", "f32le",
		"-",
	)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, fmt.Errorf("ffmpeg stdout pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start ffmpeg: %w", err)
	}

	frames, analyzeErr := analyzeReader(stdout, fps)
	// Drain any remaining stdout so ffmpeg doesn't block on a broken pipe before Wait.
	if analyzeErr != nil {
		_, _ = io.Copy(io.Discard, stdout)
	}
	waitErr := cmd.Wait()
	if analyzeErr != nil {
		return nil, analyzeErr
	}
	if waitErr != nil {
		return nil, fmt.Errorf("ffmpeg decode %q: %w: %s", audioPath, waitErr, bytes.TrimSpace(stderr.Bytes()))
	}
	return frames, nil
}

// analyzeReader consumes mono 44.1kHz little-endian float32 PCM from r in bounded
// memory and returns per-frame audio reactivity metrics.
func analyzeReader(r io.Reader, fps int) ([]FrameData, error) {
	if fps <= 0 {
		return nil, fmt.Errorf("fps must be > 0, got %d", fps)
	}

	window := hannWindow(fftSize)
	windowed := make([]float64, fftSize)
	re := make([]float64, fftSize)
	im := make([]float64, fftSize)
	mag := make([]float64, halfFFT+1)
	prevMag := make([]float64, halfFFT+1)

	bassStart, bassEnd := bandBins(bassLowHz, bassHighHz)
	midStart, midEnd := bandBins(midLowHz, midHighHz)
	highStart, highEnd := bandBins(highLowHz, highHighHz)

	var (
		rawBass     []float64
		rawMid      []float64
		rawHigh     []float64
		rawRMS      []float64
		rawFlux     []float64
		rawBassFlux []float64
		rawMidFlux  []float64
		rawHighFlux []float64
		waveforms   [][]float32
		spectra     [][]float32
	)

	specRanges := logBandRanges(waveformBins, bassLowHz, highHighHz)

	// Sliding sample buffer: bufStart is the absolute sample index of buf[0].
	var (
		buf      []float32
		bufStart int64
		eof      bool
		readBuf  = make([]byte, readChunkSamples*4)
		carry    []byte
	)

	readMore := func() error {
		for len(buf) < fftSize*2 && !eof {
			n, err := r.Read(readBuf)
			if n > 0 {
				var data []byte
				if len(carry) > 0 {
					data = append(carry, readBuf[:n]...)
					carry = nil
				} else {
					data = readBuf[:n]
				}
				rem := len(data) % 4
				if rem != 0 {
					carry = append([]byte(nil), data[len(data)-rem:]...)
					data = data[:len(data)-rem]
				}
				samples := len(data) / 4
				oldLen := len(buf)
				buf = append(buf, make([]float32, samples)...)
				for i := 0; i < samples; i++ {
					bits := binary.LittleEndian.Uint32(data[i*4 : i*4+4])
					buf[oldLen+i] = math.Float32frombits(bits)
				}
			}
			if errors.Is(err, io.EOF) {
				eof = true
				break
			}
			if err != nil {
				return fmt.Errorf("read pcm: %w", err)
			}
		}
		return nil
	}

	if err := readMore(); err != nil {
		return nil, err
	}
	if len(buf) == 0 && eof {
		return nil, nil
	}

	frameIdx := 0
	for {
		center := int64(math.Round(float64(frameIdx) * float64(sampleRate) / float64(fps)))
		winStart := center - halfFFT
		winEnd := winStart + fftSize

		// Ensure we have samples up to winEnd (or EOF).
		for !eof && bufStart+int64(len(buf)) < winEnd {
			if err := readMore(); err != nil {
				return nil, err
			}
		}

		totalSamples := bufStart + int64(len(buf))
		if eof && center >= totalSamples {
			break
		}

		// Fill windowed signal (zero-padded out of bounds) and compute RMS.
		var sumSq float64
		for i := 0; i < fftSize; i++ {
			absIdx := winStart + int64(i)
			var s float64
			if absIdx >= bufStart && absIdx < totalSamples {
				s = float64(buf[absIdx-bufStart])
			}
			sumSq += s * s
			windowed[i] = s * window[i]
		}
		rms := math.Sqrt(sumSq / float64(fftSize))

		fftMagnitudes(windowed, re, im, mag)

		bass := bandRMS(mag, bassStart, bassEnd)
		mid := bandRMS(mag, midStart, midEnd)
		high := bandRMS(mag, highStart, highEnd)

		var flux, bassFlux, midFlux, highFlux float64
		if frameIdx > 0 {
			for k := 1; k <= halfFFT; k++ {
				if diff := mag[k] - prevMag[k]; diff > 0 {
					flux += diff
					if k >= bassStart && k <= bassEnd {
						bassFlux += diff
					}
					if k >= midStart && k <= midEnd {
						midFlux += diff
					}
					if k >= highStart && k <= highEnd {
						highFlux += diff
					}
				}
			}
		}
		copy(prevMag, mag)

		// Downsample frame window into waveformBars peak-absolute amplitudes.
		wf := downsampleWaveform(buf, bufStart, totalSamples, winStart, fftSize, waveformBins)
		sp := computeSpectrum(mag, specRanges)

		rawBass = append(rawBass, bass)
		rawMid = append(rawMid, mid)
		rawHigh = append(rawHigh, high)
		rawRMS = append(rawRMS, rms)
		rawFlux = append(rawFlux, flux)
		rawBassFlux = append(rawBassFlux, bassFlux)
		rawMidFlux = append(rawMidFlux, midFlux)
		rawHighFlux = append(rawHighFlux, highFlux)
		waveforms = append(waveforms, wf)
		spectra = append(spectra, sp)

		frameIdx++

		// Advance buffer discard point so memory stays bounded.
		nextCenter := int64(math.Round(float64(frameIdx) * float64(sampleRate) / float64(fps)))
		keepFrom := nextCenter - halfFFT
		if keepFrom > bufStart {
			drop := int(keepFrom - bufStart)
			if drop >= len(buf) {
				bufStart += int64(len(buf))
				buf = buf[:0]
			} else {
				copy(buf, buf[drop:])
				buf = buf[:len(buf)-drop]
				bufStart += int64(drop)
			}
		}
	}

	n := len(rawRMS)
	if n == 0 {
		return nil, nil
	}

	dt := 1.0 / float64(fps)
	// Reference floor from overall peak prevents amplifying tiny sidelobe leakage in silent bands.
	globalBandMax := maxSlice(rawBass)
	if m := maxSlice(rawMid); m > globalBandMax {
		globalBandMax = m
	}
	if m := maxSlice(rawHigh); m > globalBandMax {
		globalBandMax = m
	}
	bandFloor := math.Max(minPeakFloor, globalBandMax*0.05)
	rmsFloor := math.Max(minPeakFloor, maxSlice(rawRMS)*0.05)

	bassNorm := normalizeAndSmooth(rawBass, dt, bandFloor)
	midNorm := normalizeAndSmooth(rawMid, dt, bandFloor)
	highNorm := normalizeAndSmooth(rawHigh, dt, bandFloor)
	rmsNorm := normalizeAndSmooth(rawRMS, dt, rmsFloor)
	beats := detectBeats(rawFlux, fps)
	broadPeak := computeBroadPeak(rawBassFlux, rawMidFlux, rawHighFlux)
	normalizeWaveforms(waveforms, dt)
	normalizeWaveforms(spectra, dt)

	frames := make([]FrameData, n)
	for i := 0; i < n; i++ {
		frames[i] = FrameData{
			Bass:      bassNorm[i],
			Mid:       midNorm[i],
			High:      highNorm[i],
			RMS:       rmsNorm[i],
			Beat:      beats[i],
			RawBass:   rawBass[i],
			RawRMS:    rawRMS[i],
			BroadPeak: broadPeak[i],
			Waveform:  waveforms[i],
			Spectrum:  spectra[i],
		}
	}
	return frames, nil
}

func bandBins(lowHz, highHz float64) (start, end int) {
	binHz := float64(sampleRate) / float64(fftSize)
	start = int(math.Floor(lowHz / binHz))
	end = int(math.Ceil(highHz / binHz))
	if start < 1 {
		start = 1
	}
	if end > halfFFT {
		end = halfFFT
	}
	if end < start {
		end = start
	}
	return start, end
}

func bandRMS(mag []float64, start, end int) float64 {
	var sumSq float64
	count := end - start + 1
	for k := start; k <= end; k++ {
		sumSq += mag[k] * mag[k]
	}
	return math.Sqrt(sumSq / float64(count))
}

type binRange struct {
	start int
	end   int
}

func logBandRanges(bins int, lowHz, highHz float64) []binRange {
	ranges := make([]binRange, bins)
	ratio := highHz / lowHz
	for i := 0; i < bins; i++ {
		f0 := lowHz * math.Pow(ratio, float64(i)/float64(bins))
		f1 := lowHz * math.Pow(ratio, float64(i+1)/float64(bins))
		s, e := bandBins(f0, f1)
		ranges[i] = binRange{start: s, end: e}
	}
	return ranges
}

func computeSpectrum(mag []float64, ranges []binRange) []float32 {
	out := make([]float32, len(ranges))
	for i, r := range ranges {
		out[i] = float32(bandRMS(mag, r.start, r.end))
	}
	return out
}

func downsampleWaveform(buf []float32, bufStart, totalSamples, winStart int64, winLen, bins int) []float32 {
	out := make([]float32, bins)
	step := float64(winLen) / float64(bins)
	for b := 0; b < bins; b++ {
		s0 := winStart + int64(math.Floor(float64(b)*step))
		s1 := winStart + int64(math.Floor(float64(b+1)*step))
		if s1 <= s0 {
			s1 = s0 + 1
		}
		var peak float32
		for idx := s0; idx < s1; idx++ {
			if idx >= bufStart && idx < totalSamples {
				v := buf[idx-bufStart]
				if v < 0 {
					v = -v
				}
				if v > peak {
					peak = v
				}
			}
		}
		out[b] = peak
	}
	return out
}

func normalizeAndSmooth(raw []float64, dt, floor float64) []float64 {
	out := make([]float64, len(raw))
	attackAlpha := 1 - math.Exp(-dt/attackTau)
	decayAlpha := 1 - math.Exp(-dt/decayTau)
	peakDecay := math.Exp(-dt / peakDecayTau)

	peak := floor
	smooth := 0.0
	for i, v := range raw {
		if v > peak {
			peak = v
		} else {
			peak = math.Max(floor, peak*peakDecay)
		}
		norm := clamp01(v / peak)
		if norm > smooth {
			smooth += attackAlpha * (norm - smooth)
		} else {
			smooth += decayAlpha * (norm - smooth)
		}
		out[i] = clamp01(smooth)
	}
	return out
}

func detectBeats(flux []float64, fps int) []float64 {
	n := len(flux)
	out := make([]float64, n)
	if n == 0 {
		return out
	}

	dt := 1.0 / float64(fps)
	winFrames := int(math.Round(beatWindowS * float64(fps)))
	if winFrames < 4 {
		winFrames = 4
	}
	cooldownFrames := int(math.Round(beatCooldown * float64(fps)))
	decayFactor := math.Exp(-dt / beatDecayTau)

	// Floor prevents tiny numerical noise in silent sections from triggering false beats.
	fluxFloor := math.Max(minFluxFloor, maxSlice(flux)*0.08)

	env := 0.0
	lastBeat := -cooldownFrames - 1

	for i := 0; i < n; i++ {
		start := i - winFrames
		if start < 0 {
			start = 0
		}
		count := i - start
		var mean, stddev float64
		if count > 0 {
			for j := start; j < i; j++ {
				mean += flux[j]
			}
			mean /= float64(count)
			for j := start; j < i; j++ {
				d := flux[j] - mean
				stddev += d * d
			}
			stddev = math.Sqrt(stddev / float64(count))
		}

		threshold := math.Max(fluxFloor, mean+beatStdMult*stddev)
		if flux[i] > threshold && i-lastBeat >= cooldownFrames {
			env = 1.0
			lastBeat = i
		} else {
			env *= decayFactor
		}
		out[i] = env
	}
	return out
}

func normalizeWaveforms(waveforms [][]float32, dt float64) {
	var globalMax float32
	for _, wf := range waveforms {
		for _, v := range wf {
			if v > globalMax {
				globalMax = v
			}
		}
	}
	floor := float64(globalMax) * 0.05
	if floor < minPeakFloor {
		floor = minPeakFloor
	}
	peakDecay := math.Exp(-dt / peakDecayTau)
	peak := floor
	for _, wf := range waveforms {
		var frameMax float64
		for _, v := range wf {
			if float64(v) > frameMax {
				frameMax = float64(v)
			}
		}
		if frameMax > peak {
			peak = frameMax
		} else {
			peak = math.Max(floor, peak*peakDecay)
		}
		inv := float32(1.0 / peak)
		for i, v := range wf {
			nv := v * inv
			if nv > 1 {
				nv = 1
			}
			wf[i] = nv
		}
	}
}

// computeBroadPeak scores brief broad-spectrum energy onsets by taking the
// geometric mean of globally-normalized positive spectral flux across the
// bass, mid, and high bands. Single-band spikes and sustained tones stay near zero.
func computeBroadPeak(bassFlux, midFlux, highFlux []float64) []float64 {
	n := len(bassFlux)
	out := make([]float64, n)
	bMax := maxSlice(bassFlux)
	mMax := maxSlice(midFlux)
	hMax := maxSlice(highFlux)
	if bMax <= minFluxFloor || mMax <= minFluxFloor || hMax <= minFluxFloor {
		return out
	}
	for i := 0; i < n; i++ {
		b := bassFlux[i] / bMax
		m := midFlux[i] / mMax
		h := highFlux[i] / hMax
		if b > 0 && m > 0 && h > 0 {
			out[i] = clamp01(math.Cbrt(b * m * h))
		}
	}
	return out
}

func maxSlice(s []float64) float64 {
	var m float64
	for _, v := range s {
		if v > m {
			m = v
		}
	}
	return m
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
