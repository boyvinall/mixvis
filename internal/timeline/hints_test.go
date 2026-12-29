package timeline

import (
	"os"
	"path/filepath"
	"testing"

	"gopkg.in/yaml.v3"

	"mixvis/internal/audio"
)

func TestFormatTimestamp(t *testing.T) {
	cases := []struct {
		sec  float64
		want string
	}{
		{0, "00:00"},
		{-5, "00:00"},
		{42, "00:42"},
		{65.5, "01:05.5"},
		{125.04, "02:05"},
		{3661, "01:01:01"},
		{3661.26, "01:01:01.3"},
		{59.99, "01:00"},
	}
	for _, tc := range cases {
		if got := FormatTimestamp(tc.sec); got != tc.want {
			t.Errorf("FormatTimestamp(%v) = %q, want %q", tc.sec, got, tc.want)
		}
	}
}

func TestDetectBreakdownsAndBuildHints(t *testing.T) {
	// 0..29s loud, 30..49s quiet breakdown, 50..89s loud.
	frames := makeFrames(10, func(sec int) (float64, float64) {
		if sec >= 30 && sec < 50 {
			return 0.15, 0.10
		}
		return 0.85, 0.80
	}, 90)

	opts := DefaultBreakdownOptions()
	spans := DetectBreakdowns(frames, 10, opts)
	if len(spans) != 1 {
		t.Fatalf("want 1 breakdown span, got %d: %+v", len(spans), spans)
	}
	sp := spans[0]
	if sp.StartSec < 30 || sp.StartSec > 31 {
		t.Errorf("StartSec = %v, want ~30.5", sp.StartSec)
	}
	if sp.EndSec < 49 || sp.EndSec > 51 {
		t.Errorf("EndSec = %v, want ~50", sp.EndSec)
	}
	if sp.EnergyRatio <= 0 || sp.EnergyRatio >= opts.EnterRatio {
		t.Errorf("EnergyRatio = %v, want in (0, %v)", sp.EnergyRatio, opts.EnterRatio)
	}

	hints := BuildHints("/tmp/test.flac", 90, 10, opts, spans)
	if hints.Audio != "/tmp/test.flac" || hints.Duration != "01:30" || len(hints.Breakdowns) != 1 {
		t.Fatalf("unexpected hints: %+v", hints)
	}

	outPath := filepath.Join(t.TempDir(), "test.hints.yaml")
	if err := WriteHintsFile(outPath, hints); err != nil {
		t.Fatalf("WriteHintsFile: %v", err)
	}

	data, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	var roundtrip HintsFile
	if err := yaml.Unmarshal(data, &roundtrip); err != nil {
		t.Fatalf("yaml.Unmarshal: %v", err)
	}
	if len(roundtrip.Breakdowns) != 1 {
		t.Fatalf("roundtrip breakdowns = %d, want 1", len(roundtrip.Breakdowns))
	}
	if roundtrip.Breakdowns[0].Start != hints.Breakdowns[0].Start {
		t.Errorf("roundtrip start = %q, want %q", roundtrip.Breakdowns[0].Start, hints.Breakdowns[0].Start)
	}
}

func TestDetectBreakdownsPrefersRawEnergy(t *testing.T) {
	// Simulate AGC pumping: smoothed RMS/Bass stay flat at 0.85 everywhere,
	// while RawRMS/RawBass show a clear breakdown from 30..50s.
	const fps = 10
	const totalSec = 90
	frames := make([]audio.FrameData, fps*totalSec)
	for s := 0; s < totalSec; s++ {
		rawR, rawB := 0.5, 4.0
		if s >= 30 && s < 50 {
			rawR, rawB = 0.08, 0.4
		}
		for f := 0; f < fps; f++ {
			frames[s*fps+f] = audio.FrameData{
				RMS:     0.85,
				Bass:    0.85,
				RawRMS:  rawR,
				RawBass: rawB,
			}
		}
	}

	spans := DetectBreakdowns(frames, fps, DefaultBreakdownOptions())
	if len(spans) != 1 {
		t.Fatalf("expected 1 breakdown from raw energy despite flat AGC, got %d: %+v", len(spans), spans)
	}
	if spans[0].StartSec < 30 || spans[0].StartSec > 31 {
		t.Errorf("StartSec = %v, want ~30.5", spans[0].StartSec)
	}
	if spans[0].EndSec < 49 || spans[0].EndSec > 51 {
		t.Errorf("EndSec = %v, want ~50", spans[0].EndSec)
	}
}

func TestDetectBreakdownsByBeatRegularity(t *testing.T) {
	// 20 fps, 90 seconds total.
	// 0..29s and 50..89s have steady 120 BPM broad-spectrum peaks (every 0.5s = 10 frames).
	// 30..49s have NO beats (only a couple of tiny non-regular blips), simulating a breakdown
	// even while raw loudness stays high (e.g., loud ambient pad/vocal).
	const fps = 20
	const totalSec = 90
	frames := make([]audio.FrameData, fps*totalSec)
	for i := range frames {
		sec := i / fps
		bp := 0.0
		if sec < 30 || sec >= 50 {
			if i%10 == 0 {
				bp = 0.85
			}
		} else if i == 38*fps {
			// Single isolated transient inside breakdown should not break the breakdown.
			bp = 0.5
		}
		frames[i] = audio.FrameData{
			RMS:       0.8,
			Bass:      0.8,
			RawRMS:    0.5,
			RawBass:   0.5,
			BroadPeak: bp,
		}
	}

	spans := DetectBreakdowns(frames, fps, DefaultBreakdownOptions())
	if len(spans) != 1 {
		t.Fatalf("expected 1 breakdown from missing regular beats, got %d: %+v", len(spans), spans)
	}
	if spans[0].StartSec < 28 || spans[0].StartSec > 34 {
		t.Errorf("StartSec = %v, want around 30s", spans[0].StartSec)
	}
	if spans[0].EndSec < 47 || spans[0].EndSec > 53 {
		t.Errorf("EndSec = %v, want around 50s", spans[0].EndSec)
	}
}
