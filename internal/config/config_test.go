package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseTimestamp(t *testing.T) {
	good := map[string]float64{
		"0": 0, "45": 45, "01:30": 90, "1:02:03": 3723,
		"00:04.5": 4.5, "01:02:03.250": 3723.25, " 10 ": 10, "90": 90,
	}
	for in, want := range good {
		got, err := ParseTimestamp(in)
		if err != nil || got != want {
			t.Errorf("ParseTimestamp(%q) = %v, %v; want %v", in, got, err, want)
		}
	}
	for _, in := range []string{"", "abc", "1:2:3:4", "-5", "01:-5", "1:75", "1:60:00", "x:10", "nan"} {
		if _, err := ParseTimestamp(in); err == nil {
			t.Errorf("ParseTimestamp(%q) expected error", in)
		}
	}
}

func load(t *testing.T, body string) (*Config, error) {
	t.Helper()
	p := filepath.Join(t.TempDir(), "mix.yaml")
	if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return Load(p)
}

func TestLoadDefaults(t *testing.T) {
	cfg, err := load(t, "mix: {audio: a.wav, output: o.mp4}\ntracks:\n  - start: \"00:00\"\n    shader: a.frag\n  - start: \"01:00.5\"\n    shader: a.frag\n    transition_duration: 4\n")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Mix.Width != 1920 || cfg.Mix.Height != 1080 || cfg.Mix.FPS != 60 {
		t.Errorf("bad mix defaults: %+v", cfg.Mix)
	}
	if cfg.Overlay.WaveformStyle != "mirrored_bars" || cfg.Overlay.Position != "bottom" {
		t.Errorf("bad overlay defaults: %+v", cfg.Overlay)
	}
	if cfg.Overlay.TrackDuration == nil || *cfg.Overlay.TrackDuration != DefaultTrackDuration {
		t.Errorf("track_duration default = %v; want %v", cfg.Overlay.TrackDuration, DefaultTrackDuration)
	}
	if cfg.Visuals.ChangeInterval == nil || *cfg.Visuals.ChangeInterval != DefaultVisualChangeInterval {
		t.Errorf("visuals.change_interval default = %v; want %v", cfg.Visuals.ChangeInterval, DefaultVisualChangeInterval)
	}
	if cfg.Visuals.TransitionDuration == nil || *cfg.Visuals.TransitionDuration != DefaultVisualTransitionDuration {
		t.Errorf("visuals.transition_duration default = %v; want %v", cfg.Visuals.TransitionDuration, DefaultVisualTransitionDuration)
	}
	if cfg.Visuals.BreakdownDetection == nil || !*cfg.Visuals.BreakdownDetection {
		t.Errorf("visuals.breakdown_detection default = %v; want true", cfg.Visuals.BreakdownDetection)
	}
	if cfg.Visuals.Vignette == nil || *cfg.Visuals.Vignette != DefaultVignette {
		t.Errorf("visuals.vignette default = %v; want %v", cfg.Visuals.Vignette, DefaultVignette)
	}
	if len(cfg.Visuals.CalmShaders) != len(DefaultCalmShaders) || len(cfg.Visuals.EnergeticShaders) != len(DefaultEnergeticShaders) {
		t.Errorf("unexpected default shader pools: calm=%d energetic=%d", len(cfg.Visuals.CalmShaders), len(cfg.Visuals.EnergeticShaders))
	}
	if cfg.Tracks[0].Transition != "dissolve" || cfg.Tracks[1].StartSec != 60.5 {
		t.Errorf("bad track parse: %+v", cfg.Tracks)
	}
}

func TestLoadTrackDuration(t *testing.T) {
	cases := []struct {
		name string
		body string
		want float64
	}{
		{"explicit zero", "mix: {audio: a.wav, output: o.mp4}\noverlay: {track_duration: 0}\ntracks: [{start: '0', shader: a.frag}]\n", 0},
		{"explicit positive", "mix: {audio: a.wav, output: o.mp4}\noverlay: {track_duration: 12.5}\ntracks: [{start: '0', shader: a.frag}]\n", 12.5},
	}
	for _, c := range cases {
		cfg, err := load(t, c.body)
		if err != nil {
			t.Fatalf("%s: unexpected error: %v", c.name, err)
		}
		if cfg.Overlay.TrackDuration == nil || *cfg.Overlay.TrackDuration != c.want {
			t.Errorf("%s: track_duration = %v; want %v", c.name, cfg.Overlay.TrackDuration, c.want)
		}
	}
}

func TestLoadErrors(t *testing.T) {
	const head = "mix: {audio: a.wav, output: o.mp4}\n"
	cases := map[string]struct{ body, want string }{
		"no audio":      {"mix: {output: o.mp4}\ntracks: [{start: '0'}]", "mix.audio"},
		"no output":     {"mix: {audio: a.wav}\ntracks: [{start: '0'}]", "mix.output"},
		"no tracks":     {head, "at least one track"},
		"bad start":     {head + "tracks: [{start: 'zz'}]", "invalid start"},
		"unsorted":      {head + "tracks: [{start: '02:00'}, {start: '01:00'}]", "ordered"},
		"neg fps":       {"mix: {audio: a, output: o, fps: -1}\ntracks: [{start: '0'}]", "positive"},
		"bad style":     {head + "overlay: {waveform_style: zig}\ntracks: [{start: '0'}]", "waveform_style"},
		"bad styles":    {head + "overlay: {waveform_styles: [line, zig]}\ntracks: [{start: '0'}]", "waveform_styles[1]"},
		"neg wave int":  {head + "overlay: {waveform_change_interval: -1}\ntracks: [{start: '0'}]", "waveform_change_interval"},
		"bad trackwave": {head + "tracks: [{start: '0', waveform_style: zig}]", "waveform_style"},
		"bad position":  {head + "overlay: {position: left}\ntracks: [{start: '0'}]", "position"},
		"neg card dur":  {head + "overlay: {track_duration: -1}\ntracks: [{start: '0'}]", "track_duration"},
		"neg vis int":   {head + "visuals: {change_interval: -1}\ntracks: [{start: '0'}]", "change_interval"},
		"neg vis dur":   {head + "visuals: {transition_duration: -1}\ntracks: [{start: '0'}]", "visuals.transition_duration"},
		"bad vignette":  {head + "visuals: {vignette: 1.5}\ntracks: [{start: '0'}]", "visuals.vignette"},
		"bad trans":     {head + "tracks: [{start: '0', transition: zoom}]", "transition"},
		"neg duration":  {head + "tracks: [{start: '0', transition_duration: -1}]", "transition_duration"},
		"bad yaml":      {"mix: [", "parse config"},
	}
	for name, c := range cases {
		_, err := load(t, c.body)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v, want error containing %q", name, err, c.want)
		}
	}
	if _, err := Load("/nonexistent/mix.yaml"); err == nil {
		t.Error("expected error for missing file")
	}
}

func TestResolveWaveformStyle(t *testing.T) {
	interval := 30.0
	cfg := OverlayConfig{
		WaveformStyle:          "line",
		WaveformStyles:         []string{"mirrored_bars", "spectrum", "circular"},
		WaveformChangeInterval: &interval,
	}

	cases := []struct {
		name  string
		t     float64
		track Track
		want  string
	}{
		{"slot 0", 0, Track{}, "mirrored_bars"},
		{"slot 1", 30, Track{}, "spectrum"},
		{"slot 2", 65, Track{}, "circular"},
		{"wraps around", 90, Track{}, "mirrored_bars"},
		{"track override wins", 30, Track{WaveformStyle: "none"}, "none"},
	}
	for _, tc := range cases {
		if got := cfg.ResolveWaveformStyle(tc.t, tc.track); got != tc.want {
			t.Errorf("%s: ResolveWaveformStyle(%v) = %q; want %q", tc.name, tc.t, got, tc.want)
		}
	}

	// Omitting waveform_change_interval with multiple waveform_styles defaults to 60s.
	loaded, err := load(t, "mix: {audio: a.wav, output: o.mp4}\noverlay: {waveform_styles: [bars, line]}\ntracks: [{start: '0', shader: a.frag}]\n")
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if loaded.Overlay.WaveformChangeInterval == nil || *loaded.Overlay.WaveformChangeInterval != DefaultWaveformChangeInterval {
		t.Fatalf("expected default waveform_change_interval=%v, got %v", DefaultWaveformChangeInterval, loaded.Overlay.WaveformChangeInterval)
	}
	if got := loaded.Overlay.ResolveWaveformStyle(61, loaded.Tracks[0]); got != "line" {
		t.Errorf("at 61s got %q; want line", got)
	}

	// Default style without cycling stays constant.
	plain, err := load(t, "mix: {audio: a.wav, output: o.mp4}\noverlay: {waveform_style: spectrum}\ntracks: [{start: '0', shader: a.frag}]\n")
	if err != nil {
		t.Fatalf("load plain: %v", err)
	}
	if got := plain.Overlay.ResolveWaveformStyle(125, plain.Tracks[0]); got != "spectrum" {
		t.Errorf("plain at 125s got %q; want spectrum", got)
	}
}

func TestTimelineAndShaderParams(t *testing.T) {
	body := `
mix: {audio: a.wav, output: o.mp4}
overlay: {waveform_style: mirrored_bars}
visuals:
  params:
    param1: {min: 0.1, max: 0.9, audio_reactive: true, audio_source: bass}
tracks:
  - start: "00:00"
    title: "T1"
timeline:
  - start: "00:00"
    shader: "neon_grid.frag"
    waveform_style: "bars"
    transition: "dissolve"
    transition_duration: 0
  - start: "01:00"
    waveform_style: "circular"
  - start: "02:00"
    shader: "plasma_rings.frag"
    transition: "radial"
    transition_duration: 8
    params:
      param1: {min: 0.3, max: 0.7}
`
	cfg, err := load(t, body)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if len(cfg.Timeline) != 3 {
		t.Fatalf("expected 3 timeline entries, got %d", len(cfg.Timeline))
	}
	if got := cfg.ResolveWaveformStyle(10, cfg.Tracks[0]); got != "bars" {
		t.Errorf("at 10s got %q; want bars", got)
	}
	if got := cfg.ResolveWaveformStyle(65, cfg.Tracks[0]); got != "circular" {
		t.Errorf("at 65s got %q; want circular", got)
	}
	if got := cfg.ResolveWaveformStyle(130, cfg.Tracks[0]); got != "circular" {
		t.Errorf("at 130s got %q; want circular", got)
	}
	merged := MergeShaderParams(cfg.Visuals.Params, cfg.Timeline[2].Params)
	if merged == nil || merged.Param1 == nil {
		t.Fatal("expected merged param1")
	}
	if *merged.Param1.Min != 0.3 || *merged.Param1.Max != 0.7 {
		t.Errorf("merged min/max = %v/%v; want 0.3/0.7", *merged.Param1.Min, *merged.Param1.Max)
	}
	if merged.Param1.AudioReactive == nil || !*merged.Param1.AudioReactive || merged.Param1.AudioSource != "bass" {
		t.Errorf("expected inherited audio_reactive=true source=bass, got %+v", *merged.Param1)
	}

	badCases := map[string]string{
		"bad order":       "mix: {audio: a, output: o}\ntracks: [{start: '0'}]\ntimeline: [{start: '02:00'}, {start: '01:00'}]",
		"min > max":       "mix: {audio: a, output: o}\ntracks: [{start: '0'}]\nvisuals: {params: {param1: {min: 0.8, max: 0.2}}}",
		"bad source":      "mix: {audio: a, output: o}\ntracks: [{start: '0'}]\nvisuals: {params: {param2: {audio_source: treble}}}",
		"bad tl trans":    "mix: {audio: a, output: o}\ntracks: [{start: '0'}]\ntimeline: [{start: '0', transition: zoom}]",
		"bad tl waveform": "mix: {audio: a, output: o}\ntracks: [{start: '0'}]\ntimeline: [{start: '0', waveform_style: zig}]",
	}
	for name, y := range badCases {
		if _, err := load(t, y); err == nil {
			t.Errorf("%s: expected validation error", name)
		}
	}
}

func TestLoadResolvesRelativePaths(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "sub")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	body := `
mix:
  audio: "./beats.flac"
  output: "/abs/out.mp4"
overlay:
  font_path: "fonts/main.ttf"
tracks:
  - start: "00:00"
    art: "cover.jpg"
    shader: "../shaders/neon_grid.frag"
  - start: "01:00"
    art: "/abs/cover2.jpg"
    shader: "/abs/neon.frag"
`
	p := filepath.Join(dir, "mix.yaml")
	if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}

	cfg, err := Load(p)
	if err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name, got, want string
	}{
		{"mix.audio", cfg.Mix.Audio, filepath.Join(dir, "beats.flac")},
		{"mix.output abs", cfg.Mix.Output, "/abs/out.mp4"},
		{"overlay.font_path", cfg.Overlay.FontPath, filepath.Join(dir, "fonts", "main.ttf")},
		{"track0.art", cfg.Tracks[0].Art, filepath.Join(dir, "cover.jpg")},
		{"track0.shader", cfg.Tracks[0].Shader, filepath.Join(filepath.Dir(dir), "shaders", "neon_grid.frag")},
		{"track1.art abs", cfg.Tracks[1].Art, "/abs/cover2.jpg"},
		{"track1.shader abs", cfg.Tracks[1].Shader, "/abs/neon.frag"},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("%s = %q; want %q", c.name, c.got, c.want)
		}
	}
}

func TestValidateShaderCoverageAndCueOrder(t *testing.T) {
	const head = "mix: {audio: a.wav, output: o.mp4}\n"
	cases := map[string]struct{ body, want string }{
		"no shader anywhere": {head + "tracks: [{start: '0'}]\n", "shader is required"},
		"cue order after transition shift": {
			head + "tracks: [{start: '0'}]\ntimeline: [{start: '10:00', shader: a.frag, transition_duration: 60}, {start: '10:30', shader: b.frag, transition_duration: 5}]\n",
			"must be after the previous shader cue",
		},
	}
	for name, c := range cases {
		_, err := load(t, c.body)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: got %v, want error containing %q", name, err, c.want)
		}
	}
	if _, err := load(t, head+"tracks: [{start: '0'}]\ntimeline: [{start: '0', shader: a.frag}]\n"); err != nil {
		t.Errorf("cue shader should satisfy coverage: %v", err)
	}
}

func TestParseTransition(t *testing.T) {
	valid := []struct {
		spec  string
		mode  string
		count int
	}{
		{"dissolve", "dissolve", 1},
		{"clock", "clock", 1},
		{"clock:1", "clock", 1},
		{"clock:3", "clock", 3},
		{"clock:32", "clock", 32},
	}
	for _, tc := range valid {
		mode, count, err := ParseTransition(tc.spec)
		if err != nil {
			t.Errorf("ParseTransition(%q) unexpected error: %v", tc.spec, err)
			continue
		}
		if mode != tc.mode || count != tc.count {
			t.Errorf("ParseTransition(%q) = (%q, %d), want (%q, %d)", tc.spec, mode, count, tc.mode, tc.count)
		}
	}

	invalid := []string{"", "unknown", "clock:", "clock:0", "clock:-1", "clock:33", "clock:abc", "wipe:3", "blinds:4"}
	for _, spec := range invalid {
		if _, _, err := ParseTransition(spec); err == nil {
			t.Errorf("ParseTransition(%q) expected error, got nil", spec)
		}
	}
}
