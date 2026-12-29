package audio

import (
	"bytes"
	"encoding/binary"
	"math"
	"os/exec"
	"path/filepath"
	"testing"
)

func encodePCM(samples []float32) *bytes.Reader {
	buf := make([]byte, len(samples)*4)
	for i, s := range samples {
		binary.LittleEndian.PutUint32(buf[i*4:i*4+4], math.Float32bits(s))
	}
	return bytes.NewReader(buf)
}

func makeSine(freqHz float64, durationSec float64, amp float64) []float32 {
	n := int(math.Round(durationSec * sampleRate))
	out := make([]float32, n)
	for i := range out {
		t := float64(i) / sampleRate
		out[i] = float32(amp * math.Sin(2*math.Pi*freqHz*t))
	}
	return out
}

func makeClicks(durationSec, intervalSec float64) []float32 {
	n := int(math.Round(durationSec * sampleRate))
	out := make([]float32, n)
	step := int(math.Round(intervalSec * sampleRate))
	for start := step / 2; start < n; start += step {
		// Short broadband burst (exponentially decaying click).
		for j := 0; j < 200 && start+j < n; j++ {
			env := math.Exp(-float64(j) / 35.0)
			out[start+j] = float32(0.9 * env * math.Sin(2*math.Pi*120*float64(j)/sampleRate+0.7*float64(j)))
		}
	}
	return out
}

func avgField(frames []FrameData, start, end int, f func(FrameData) float64) float64 {
	var sum float64
	for i := start; i < end; i++ {
		sum += f(frames[i])
	}
	return sum / float64(end-start)
}

func TestFFTSinePeak(t *testing.T) {
	const n = 2048
	const targetBin = 46 // ~990.5 Hz
	re := make([]float64, n)
	im := make([]float64, n)
	for i := 0; i < n; i++ {
		re[i] = math.Sin(2 * math.Pi * targetBin * float64(i) / n)
	}
	fft(re, im)

	maxBin := 0
	maxMag := 0.0
	for k := 0; k <= n/2; k++ {
		m := math.Hypot(re[k], im[k])
		if m > maxMag {
			maxMag = m
			maxBin = k
		}
	}
	if maxBin != targetBin {
		t.Fatalf("peak bin = %d, want %d", maxBin, targetBin)
	}
}

func TestAnalyzeBands(t *testing.T) {
	cases := []struct {
		name string
		freq float64
		want string
	}{
		{name: "60Hz triggers Bass", freq: 60, want: "bass"},
		{name: "1kHz triggers Mid", freq: 1000, want: "mid"},
		{name: "8kHz triggers High", freq: 8000, want: "high"},
	}

	const fps = 60
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			samples := makeSine(tc.freq, 1.0, 0.8)
			frames, err := analyzeReader(encodePCM(samples), fps)
			if err != nil {
				t.Fatalf("analyzeReader: %v", err)
			}
			if len(frames) != fps {
				t.Fatalf("len(frames) = %d, want %d", len(frames), fps)
			}

			// Measure steady-state second half of the signal.
			start, end := fps/2, fps
			bass := avgField(frames, start, end, func(fd FrameData) float64 { return fd.Bass })
			mid := avgField(frames, start, end, func(fd FrameData) float64 { return fd.Mid })
			high := avgField(frames, start, end, func(fd FrameData) float64 { return fd.High })
			rms := avgField(frames, start, end, func(fd FrameData) float64 { return fd.RMS })

			if rms < 0.7 {
				t.Errorf("RMS = %.3f, want >= 0.7", rms)
			}
			switch tc.want {
			case "bass":
				if !(bass > 0.7 && bass > mid*3 && bass > high*3) {
					t.Errorf("expected bass dominant, got bass=%.3f mid=%.3f high=%.3f", bass, mid, high)
				}
			case "mid":
				if !(mid > 0.7 && mid > bass*3 && mid > high*3) {
					t.Errorf("expected mid dominant, got bass=%.3f mid=%.3f high=%.3f", bass, mid, high)
				}
			case "high":
				if !(high > 0.7 && high > bass*3 && high > mid*3) {
					t.Errorf("expected high dominant, got bass=%.3f mid=%.3f high=%.3f", bass, mid, high)
				}
			}

			for i, fd := range frames {
				if len(fd.Waveform) != waveformBins {
					t.Fatalf("frame %d waveform len = %d, want %d", i, len(fd.Waveform), waveformBins)
				}
				for name, v := range map[string]float64{
					"bass": fd.Bass, "mid": fd.Mid, "high": fd.High, "rms": fd.RMS, "beat": fd.Beat,
				} {
					if v < 0 || v > 1 || math.IsNaN(v) {
						t.Errorf("frame %d %s out of [0,1]: %v", i, name, v)
					}
				}
			}
		})
	}
}

func TestAnalyzeBeatOnsets(t *testing.T) {
	const fps = 60
	// 120 BPM clicks (every 0.5s) across 3.0s => 6 clicks.
	samples := makeClicks(3.0, 0.5)
	frames, err := analyzeReader(encodePCM(samples), fps)
	if err != nil {
		t.Fatalf("analyzeReader: %v", err)
	}

	var peaks int
	for _, fd := range frames {
		if fd.Beat == 1.0 {
			peaks++
		}
	}
	if peaks < 4 || peaks > 7 {
		t.Fatalf("detected %d beat peaks, want between 4 and 7 (6 clicks)", peaks)
	}
	// Verify envelope decays below 0.5 between clicks.
	minAfterPeak := 1.0
	for i := 0; i < len(frames); i++ {
		if frames[i].Beat == 1.0 {
			for j := i + 1; j < len(frames) && j <= i+20; j++ {
				if frames[j].Beat < minAfterPeak {
					minAfterPeak = frames[j].Beat
				}
			}
			break
		}
	}
	if minAfterPeak >= 0.5 {
		t.Errorf("beat envelope did not decay cleanly: min after peak = %.3f", minAfterPeak)
	}
}

func TestAnalyzeSilence(t *testing.T) {
	const fps = 60
	samples := make([]float32, sampleRate) // 1 second of silence
	frames, err := analyzeReader(encodePCM(samples), fps)
	if err != nil {
		t.Fatalf("analyzeReader: %v", err)
	}
	for i, fd := range frames {
		if fd.Bass != 0 || fd.Mid != 0 || fd.High != 0 || fd.RMS != 0 || fd.Beat != 0 {
			t.Fatalf("frame %d non-zero on silence: %+v", i, fd)
		}
	}
}

func TestAnalyzeInvalidArgs(t *testing.T) {
	if _, err := Analyze("", 60); err == nil {
		t.Error("expected error for empty audio path")
	}
	if _, err := Analyze("missing.wav", 0); err == nil {
		t.Error("expected error for fps=0")
	}
}

func TestAnalyzeFFmpeg(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	wavPath := filepath.Join(t.TempDir(), "tone.wav")
	gen := exec.Command("ffmpeg", "-v", "error", "-y",
		"-f", "lavfi", "-i", "sine=frequency=1000:duration=1",
		"-ac", "1", "-ar", "44100", wavPath)
	if out, err := gen.CombinedOutput(); err != nil {
		t.Fatalf("generate test wav: %v: %s", err, out)
	}

	frames, err := Analyze(wavPath, 60)
	if err != nil {
		t.Fatalf("Analyze: %v", err)
	}
	if len(frames) < 58 || len(frames) > 62 {
		t.Fatalf("len(frames) = %d, want ~60", len(frames))
	}
	mid := avgField(frames, len(frames)/2, len(frames), func(fd FrameData) float64 { return fd.Mid })
	bass := avgField(frames, len(frames)/2, len(frames), func(fd FrameData) float64 { return fd.Bass })
	if mid < 0.7 || mid <= bass*3 {
		t.Errorf("expected mid dominant via ffmpeg decode, got mid=%.3f bass=%.3f", mid, bass)
	}
}
