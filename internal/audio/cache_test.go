package audio

import (
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func TestAnalysisCacheRoundTrip(t *testing.T) {
	frames := []FrameData{
		{
			Bass:      0.1,
			Mid:       0.2,
			High:      0.3,
			RMS:       0.4,
			Beat:      0.5,
			RawBass:   0.6,
			RawRMS:    0.7,
			BroadPeak: 0.8,
			Waveform:  []float32{0.1, 0.5, 0.9},
			Spectrum:  []float32{0.2, 0.4},
		},
		{
			Bass:      0.9,
			Mid:       0.8,
			High:      0.7,
			RMS:       0.6,
			Beat:      0.5,
			RawBass:   0.4,
			RawRMS:    0.3,
			BroadPeak: 0.2,
			Waveform:  []float32{0.3, 0.6, 0.1},
			Spectrum:  []float32{0.8, 0.1},
		},
	}

	path := filepath.Join(t.TempDir(), "entry.bin")
	if err := saveAnalysisCache(path, 60, frames); err != nil {
		t.Fatalf("saveAnalysisCache: %v", err)
	}

	got, err := loadAnalysisCache(path, 60)
	if err != nil {
		t.Fatalf("loadAnalysisCache: %v", err)
	}
	if !reflect.DeepEqual(got, frames) {
		t.Fatalf("round-trip mismatch:\ngot:  %+v\nwant: %+v", got, frames)
	}

	if _, err := loadAnalysisCache(path, 30); err == nil {
		t.Fatal("expected error for mismatched fps")
	}

	if err := os.WriteFile(path, []byte("bad"), 0o644); err != nil {
		t.Fatalf("corrupt cache: %v", err)
	}
	if _, err := loadAnalysisCache(path, 60); err == nil {
		t.Fatal("expected error for corrupt cache file")
	}
}

func TestAnalyzeCachedInDir(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not found on PATH")
	}

	dir := t.TempDir()
	cacheDir := filepath.Join(dir, "cache")
	wavPath := filepath.Join(dir, "tone.wav")

	cmd := exec.Command("ffmpeg",
		"-v", "error",
		"-f", "lavfi",
		"-i", "sine=frequency=440:duration=0.5",
		"-y", wavPath,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("generate wav: %v: %s", err, out)
	}

	// First call: cache miss.
	frames1, hit1, err := analyzeCachedInDir(cacheDir, wavPath, 30)
	if err != nil {
		t.Fatalf("first analyzeCachedInDir: %v", err)
	}
	if hit1 {
		t.Fatal("expected first call to be a cache miss")
	}
	if len(frames1) == 0 {
		t.Fatal("expected non-empty frames")
	}

	// Second call: cache hit with identical data.
	frames2, hit2, err := analyzeCachedInDir(cacheDir, wavPath, 30)
	if err != nil {
		t.Fatalf("second analyzeCachedInDir: %v", err)
	}
	if !hit2 {
		t.Fatal("expected second call to be a cache hit")
	}
	if !reflect.DeepEqual(frames1, frames2) {
		t.Fatal("cached frames differ from fresh analysis")
	}

	// Touch file mtime: cache miss again.
	future := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(wavPath, future, future); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
	_, hit3, err := analyzeCachedInDir(cacheDir, wavPath, 30)
	if err != nil {
		t.Fatalf("third analyzeCachedInDir: %v", err)
	}
	if hit3 {
		t.Fatal("expected cache miss after file mtime changed")
	}
}
