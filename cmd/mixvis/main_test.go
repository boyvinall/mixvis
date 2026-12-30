package main

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"mixvis/internal/config"
	"mixvis/internal/encoder"
)

func TestFrameRange(t *testing.T) {
	cases := []struct {
		avail, fps      int
		start, dur      float64
		wantFirst, want int
	}{
		{600, 60, 0, 0, 0, 600},
		{600, 60, 2, 3, 120, 180},
		{600, 60, 8, 5, 480, 120},
		{600, 60, 20, 5, 600, 0},
	}
	for _, c := range cases {
		f, n := frameRange(c.avail, c.fps, c.start, c.dur)
		if f != c.wantFirst || n != c.want {
			t.Errorf("%+v -> %d,%d", c, f, n)
		}
	}
}

func TestAppValidation(t *testing.T) {
	dir := t.TempDir()
	shaderPath := filepath.Join(dir, "test.frag")
	if err := os.WriteFile(shaderPath, []byte("#version 330 core\nvoid main(){}"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfgPath := filepath.Join(dir, "mix.yaml")
	yaml := "mix:\n  audio: " + filepath.Join(dir, "audio.wav") +
		"\n  output: " + filepath.Join(dir, "out.mp4") +
		"\ntracks:\n  - start: '00:00'\n    artist: A\n    title: T\n    shader: " + shaderPath + "\n"
	if err := os.WriteFile(cfgPath, []byte(yaml), 0o644); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name    string
		args    []string
		wantErr string
	}{
		{
			name: "dry run succeeds with double-dash flags",
			args: []string{"mixvis", "--dry-run", "--config", cfgPath},
		},
		{
			name: "dry run succeeds with single-dash flags",
			args: []string{"mixvis", "-dry-run", "-config", cfgPath},
		},
		{
			name: "dry run succeeds with duration flags",
			args: []string{"mixvis", "--dry-run", "--config", cfgPath, "--start", "2m26s", "--duration", "30s"},
		},
		{
			name:    "negative start rejected",
			args:    []string{"mixvis", "--dry-run", "--config", cfgPath, "--start", "-1s"},
			wantErr: "--start and --duration must be >= 0",
		},
		{
			name:    "negative duration rejected",
			args:    []string{"mixvis", "--dry-run", "--config", cfgPath, "--duration", "-2s"},
			wantErr: "--start and --duration must be >= 0",
		},
		{
			name: "dry run succeeds with resolution override",
			args: []string{"mixvis", "--dry-run", "--config", cfgPath, "--resolution", "320x240"},
		},
		{
			name:    "invalid resolution rejected",
			args:    []string{"mixvis", "--dry-run", "--config", cfgPath, "--resolution", "bad"},
			wantErr: "invalid --resolution",
		},
		{
			name:    "missing config rejected",
			args:    []string{"mixvis", "--dry-run", "--config", filepath.Join(dir, "missing.yaml")},
			wantErr: "load config:",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := newApp().Run(context.Background(), tc.args)
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("expected error containing %q, got %v", tc.wantErr, err)
			}
		})
	}
}

func TestDefaultHintsPath(t *testing.T) {
	cases := []struct {
		audio string
		want  string
	}{
		{"mix.flac", "mix.hints.yaml"},
		{"/a/b/my_mix.wav", "/a/b/my_mix.hints.yaml"},
		{"/a/b/noext", "/a/b/noext.hints.yaml"},
	}
	for _, tc := range cases {
		if got := defaultHintsPath(tc.audio); got != tc.want {
			t.Errorf("defaultHintsPath(%q) = %q, want %q", tc.audio, got, tc.want)
		}
	}
}

func TestAnalyzeCommandValidation(t *testing.T) {
	cases := []struct {
		name    string
		args    []string
		wantErr string
	}{
		{
			name:    "missing audio path",
			args:    []string{"mixvis", "analyze"},
			wantErr: "audio path is required",
		},
		{
			name:    "invalid fps",
			args:    []string{"mixvis", "analyze", "--audio", "a.wav", "--fps", "0"},
			wantErr: "--fps must be > 0",
		},
		{
			name:    "invalid min-duration",
			args:    []string{"mixvis", "analyze", "--audio", "a.wav", "--min-duration", "-1"},
			wantErr: "--min-duration must be > 0",
		},
		{
			name:    "invalid recover-duration",
			args:    []string{"mixvis", "analyze", "--audio", "a.wav", "--recover-duration", "0"},
			wantErr: "--recover-duration must be > 0",
		},
		{
			name:    "enter ratio out of range",
			args:    []string{"mixvis", "analyze", "--audio", "a.wav", "--enter-ratio", "1.5"},
			wantErr: "--enter-ratio must be in (0, 1]",
		},
		{
			name:    "exit ratio out of range",
			args:    []string{"mixvis", "analyze", "--audio", "a.wav", "--exit-ratio", "0"},
			wantErr: "--exit-ratio must be in (0, 1]",
		},
		{
			name:    "enter ratio greater than exit ratio",
			args:    []string{"mixvis", "analyze", "--audio", "a.wav", "--enter-ratio", "0.9", "--exit-ratio", "0.5"},
			wantErr: "--enter-ratio (0.9) must be <= --exit-ratio (0.5)",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := newApp().Run(context.Background(), tc.args)
			if err == nil {
				t.Fatalf("expected error containing %q, got nil", tc.wantErr)
			}
			if !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("expected error containing %q, got %v", tc.wantErr, err)
			}
		})
	}
}

func TestAnalyzeCommandEndToEnd(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not found on PATH")
	}

	dir := t.TempDir()
	wavPath := filepath.Join(dir, "sample.wav")
	if err := encoder.WriteTestWAV(wavPath, 2.0); err != nil {
		t.Fatalf("WriteTestWAV: %v", err)
	}
	outPath := filepath.Join(dir, "custom.hints.yaml")

	if err := newApp().Run(context.Background(), []string{"mixvis", "analyse", "-o", outPath, wavPath}); err != nil {
		t.Fatalf("analyze failed: %v", err)
	}
	b, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatalf("read hints file: %v", err)
	}
	content := string(b)
	if !strings.Contains(content, "audio: "+wavPath) {
		t.Errorf("hints YAML missing audio path:\n%s", content)
	}
	if !strings.Contains(content, "breakdowns:") {
		t.Errorf("hints YAML missing breakdowns field:\n%s", content)
	}
}

func TestShellCompletion(t *testing.T) {
	shells := []struct {
		shell string
		want  string
	}{
		{"bash", "mixvis"},
		{"zsh", "mixvis"},
		{"fish", "mixvis"},
		{"pwsh", "Register-ArgumentCompleter"},
	}

	for _, tc := range shells {
		t.Run("script/"+tc.shell, func(t *testing.T) {
			var out bytes.Buffer
			app := newApp()
			app.Writer = &out
			if err := app.Run(context.Background(), []string{"mixvis", "completion", tc.shell}); err != nil {
				t.Fatalf("completion %s failed: %v", tc.shell, err)
			}
			if !strings.Contains(out.String(), tc.want) {
				t.Errorf("completion %s output missing %q:\n%s", tc.shell, tc.want, out.String())
			}
		})
	}

	t.Run("lists commands", func(t *testing.T) {
		var out bytes.Buffer
		app := newApp()
		app.Writer = &out
		if err := app.Run(context.Background(), []string{"mixvis", "--generate-shell-completion"}); err != nil {
			t.Fatalf("--generate-shell-completion failed: %v", err)
		}
		if !strings.Contains(out.String(), "analyze") {
			t.Errorf("expected analyze in completions, got:\n%s", out.String())
		}
	})

	t.Run("lists flags", func(t *testing.T) {
		var out bytes.Buffer
		app := newApp()
		app.Writer = &out
		if err := app.Run(context.Background(), []string{"mixvis", "--", "--generate-shell-completion"}); err != nil {
			t.Fatalf("--generate-shell-completion for flags failed: %v", err)
		}
		if !strings.Contains(out.String(), "--config") {
			t.Errorf("expected --config in flag completions, got:\n%s", out.String())
		}
	})

	t.Run("visible in help", func(t *testing.T) {
		var out bytes.Buffer
		app := newApp()
		app.Writer = &out
		if err := app.Run(context.Background(), []string{"mixvis", "--help"}); err != nil {
			t.Fatalf("--help failed: %v", err)
		}
		if !strings.Contains(out.String(), "completion") {
			t.Errorf("expected completion command in help output:\n%s", out.String())
		}
	})
}

func TestParseResolution(t *testing.T) {
	cases := []struct {
		input   string
		wantW   int
		wantH   int
		wantErr bool
	}{
		{"320x240", 320, 240, false},
		{"1920X1080", 1920, 1080, false},
		{" 640x360 ", 640, 360, false},
		{"", 0, 0, true},
		{"320", 0, 0, true},
		{"320x240x1", 0, 0, true},
		{"0x240", 0, 0, true},
		{"320x-1", 0, 0, true},
		{"axb", 0, 0, true},
	}
	for _, tc := range cases {
		w, h, err := parseResolution(tc.input)
		if tc.wantErr {
			if err == nil {
				t.Errorf("parseResolution(%q) = (%d, %d, nil), want error", tc.input, w, h)
			}
			continue
		}
		if err != nil {
			t.Errorf("parseResolution(%q) unexpected error: %v", tc.input, err)
			continue
		}
		if w != tc.wantW || h != tc.wantH {
			t.Errorf("parseResolution(%q) = (%d, %d), want (%d, %d)", tc.input, w, h, tc.wantW, tc.wantH)
		}
	}
}

func TestAdjacentTransitionLead(t *testing.T) {
	tracks := []config.Track{
		{StartSec: 0},
		{StartSec: 100, TransitionDuration: 10},
		{StartSec: 200, TransitionDuration: 0},
	}
	cases := []struct {
		name    string
		t       float64
		forward bool
		want    float64
		ok      bool
	}{
		{"forward from start", 0, true, 88, true},
		{"forward inside lead window skips to next", 89, true, 198, true},
		{"forward past last", 199, true, 0, false},
		{"backward from middle", 150, false, 88, true},
		{"backward just after landing goes earlier", 88.2, false, 0, true},
		{"backward before first", 50, false, 0, true},
	}
	for _, c := range cases {
		got, ok := adjacentTransitionLead(tracks, c.t, c.forward)
		if ok != c.ok || (ok && got != c.want) {
			t.Errorf("%s: got (%v, %v), want (%v, %v)", c.name, got, ok, c.want, c.ok)
		}
	}
}
