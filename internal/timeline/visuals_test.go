package timeline

import (
	"slices"
	"testing"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

func f64(v float64) *float64 { return &v }
func bval(v bool) *bool      { return &v }

func makeFrames(fps int, fn func(sec int) (rms, bass float64), totalSec int) []audio.FrameData {
	out := make([]audio.FrameData, fps*totalSec)
	for s := 0; s < totalSec; s++ {
		rms, bass := fn(s)
		for f := 0; f < fps; f++ {
			out[s*fps+f] = audio.FrameData{RMS: rms, Bass: bass}
		}
	}
	return out
}

func TestPlanVisualsDisabled(t *testing.T) {
	tracks := []config.Track{tr("t1", 0, 0), tr("t2", 180, 8)}
	tracks[0].Shader = "neon_grid.frag"
	tracks[1].Shader = "fractal_tunnel.frag"
	cfg := config.VisualsConfig{
		ChangeInterval:     f64(0),
		TransitionDuration: f64(6),
		BreakdownDetection: bval(false),
	}
	got := PlanVisuals(tracks, nil, 60, cfg)
	if len(got) != 2 || got[0].Shader != "neon_grid.frag" || got[1].Shader != "fractal_tunnel.frag" {
		t.Fatalf("unexpected disabled plan: %+v", got)
	}
}

func TestPlanVisualsPeriodicRotation(t *testing.T) {
	tracks := []config.Track{
		{Title: "t1", StartSec: 0, Shader: "neon_grid.frag", Transition: "dissolve", TransitionDuration: 0},
		{Title: "t2", StartSec: 200, Shader: "fractal_tunnel.frag", Transition: "wipe", TransitionDuration: 8},
	}
	frames := makeFrames(10, func(int) (float64, float64) { return 0.8, 0.8 }, 240)
	cfg := config.VisualsConfig{
		ChangeInterval:     f64(60),
		TransitionDuration: f64(6),
		BreakdownDetection: bval(false),
		EnergeticShaders:   []string{"a.frag", "b.frag", "c.frag"},
	}

	got := PlanVisuals(tracks, frames, 10, cfg)
	if len(got) < 4 {
		t.Fatalf("expected periodic changes within 200s track, got %d segments: %+v", len(got), got)
	}
	// First track starts with its configured shader.
	if got[0].StartSec != 0 || got[0].Shader != "neon_grid.frag" {
		t.Errorf("track 1 start altered: %+v", got[0])
	}
	// Consecutive segments must never repeat the same shader.
	for i := 1; i < len(got); i++ {
		if got[i].StartSec < got[i-1].StartSec {
			t.Errorf("unordered segment %d: %v < %v", i, got[i].StartSec, got[i-1].StartSec)
		}
		if got[i].Shader == got[i-1].Shader {
			t.Errorf("segment %d repeated shader %q", i, got[i].Shader)
		}
	}
	// Track 2's configured shader and transition must be preserved at t=200.
	foundT2 := false
	for _, s := range got {
		if s.StartSec == 200 && s.Shader == "fractal_tunnel.frag" && s.Transition == "wipe" && s.TransitionDuration == 8 {
			foundT2 = true
		}
	}
	if !foundT2 {
		t.Errorf("track 2 boundary not preserved in %+v", got)
	}
}

func TestPlanVisualsBreakdownSwitchesToCalmAndBack(t *testing.T) {
	tracks := []config.Track{
		{Title: "t1", StartSec: 0, Shader: "neon_grid.frag", Transition: "dissolve", TransitionDuration: 0},
	}
	// 0..39s loud, 40..64s quiet breakdown, 65..120s loud drop again.
	frames := makeFrames(10, func(sec int) (float64, float64) {
		if sec >= 40 && sec < 65 {
			return 0.18, 0.08
		}
		return 0.85, 0.80
	}, 120)

	calm := []string{"aurora_nebula.frag", "metaballs.frag"}
	energetic := []string{"arena_lasers.frag", "downspiral.frag"}
	cfg := config.VisualsConfig{
		ChangeInterval:     f64(0), // Isolate breakdown detection only.
		TransitionDuration: f64(6),
		BreakdownDetection: bval(true),
		CalmShaders:        calm,
		EnergeticShaders:   energetic,
	}

	got := PlanVisuals(tracks, frames, 10, cfg)
	if len(got) != 3 {
		t.Fatalf("want 3 segments (intro, breakdown, drop), got %d: %+v", len(got), got)
	}
	if got[0].Shader != "neon_grid.frag" {
		t.Errorf("intro shader = %q; want neon_grid.frag", got[0].Shader)
	}
	if !slices.Contains(calm, got[1].Shader) {
		t.Errorf("breakdown shader %q not in calm pool %v", got[1].Shader, calm)
	}
	if got[1].StartSec < 40 || got[1].StartSec > 42 {
		t.Errorf("breakdown started at %v; want around 40-41s", got[1].StartSec)
	}
	if !slices.Contains(energetic, got[2].Shader) {
		t.Errorf("post-breakdown shader %q not in energetic pool %v", got[2].Shader, energetic)
	}
	if got[2].StartSec < 64 || got[2].StartSec > 68 {
		t.Errorf("drop resumed at %v; want around 65s", got[2].StartSec)
	}
}

func TestBuildVisualTimelineExplicit(t *testing.T) {
	cfg := &config.Config{
		Mix: config.MixConfig{FPS: 60},
		Visuals: config.VisualsConfig{
			ChangeInterval: f64(30),
			Params: &config.ShaderParams{
				Param1: &config.ParamConfig{Min: f64(0.1), Max: f64(0.9), AudioReactive: bval(true), AudioSource: "bass"},
			},
		},
		Tracks: []config.Track{
			{Title: "T1", StartSec: 0, Shader: "ignored.frag"},
		},
		Timeline: []config.TimelineEvent{
			{Start: "00:00", StartSec: 0, Shader: "neon_grid.frag", WaveformStyle: "mirrored_bars", Transition: "dissolve", TransitionDuration: 0},
			{Start: "01:00", StartSec: 60, WaveformStyle: "circular"},
			{Start: "02:00", StartSec: 120, Shader: "aurora_nebula.frag", Transition: "radial", TransitionDuration: 6, Params: &config.ShaderParams{
				Param1: &config.ParamConfig{Min: f64(0.3), Max: f64(0.6)},
			}},
		},
	}

	got := BuildVisualTimeline(cfg, nil)
	if len(got) != 2 {
		t.Fatalf("expected 2 explicit shader segments, got %d: %+v", len(got), got)
	}
	if got[0].Shader != "neon_grid.frag" || got[1].Shader != "aurora_nebula.frag" {
		t.Errorf("unexpected shaders: %+v", got)
	}
	if got[1].Transition != "radial" || got[1].TransitionDuration != 6 {
		t.Errorf("unexpected transition on segment 1: %+v", got[1])
	}
	// Transition specified at 120s with 6s duration should start at 120s and finish at 126s.
	if got[1].StartSec != 126 {
		t.Errorf("segment 1 StartSec = %v, want 126 (120 + 6)", got[1].StartSec)
	}
	if s := Resolve(got, 119.9, 0); s.InTransition {
		t.Errorf("expected no transition before 120s: %+v", s)
	}
	if s := Resolve(got, 120, 0); !s.InTransition || s.TransitionProgress != 0 || s.Next.Shader != "aurora_nebula.frag" {
		t.Errorf("expected transition start at 120s: %+v", s)
	}
	if s := Resolve(got, 123, 0); !s.InTransition || !near(s.TransitionProgress, 0.5) {
		t.Errorf("expected midpoint transition at 123s: %+v", s)
	}
	if s := Resolve(got, 126, 0); s.InTransition || s.Active.Shader != "aurora_nebula.frag" {
		t.Errorf("expected transition complete at 126s: %+v", s)
	}
	if got[1].Params == nil || got[1].Params.Param1 == nil || *got[1].Params.Param1.Min != 0.3 || !*got[1].Params.Param1.AudioReactive {
		t.Errorf("expected merged params on segment 1, got %+v", got[1].Params)
	}
}
