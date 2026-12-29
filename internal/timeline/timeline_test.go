package timeline

import (
	"math"
	"testing"

	"mixvis/internal/config"
)

func tr(title string, start, dur float64) config.Track {
	return config.Track{Title: title, StartSec: start, TransitionDuration: dur, Transition: "dissolve"}
}

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestEmpty(t *testing.T) {
	if s := Resolve(nil, 5, CardHold); s.InTransition || s.OverlayAlpha != 0 {
		t.Errorf("unexpected %+v", s)
	}
}

func TestActiveSelection(t *testing.T) {
	tracks := []config.Track{tr("a", 0, 0), tr("b", 100, 0), tr("c", 200, 0)}
	for ts, want := range map[float64]string{-1: "a", 0: "a", 99.99: "a", 100: "b", 150: "b", 200: "c", 9999: "c"} {
		if got := Resolve(tracks, ts, CardHold).Active.Title; got != want {
			t.Errorf("t=%v active=%s want %s", ts, got, want)
		}
	}
}

func TestTransitionWindow(t *testing.T) {
	tracks := []config.Track{tr("a", 0, 0), tr("b", 100, 10)}
	if Resolve(tracks, 89.9, CardHold).InTransition {
		t.Error("before window")
	}
	s := Resolve(tracks, 95, CardHold)
	if !s.InTransition || s.Next.Title != "b" || s.Active.Title != "a" || !near(s.TransitionProgress, 0.5) {
		t.Errorf("mid window: %+v", s)
	}
	if s := Resolve(tracks, 90, CardHold); !s.InTransition || s.TransitionProgress != 0 {
		t.Errorf("window start: %+v", s)
	}
	if s := Resolve(tracks, 100, CardHold); s.InTransition || s.Active.Title != "b" {
		t.Errorf("window end: %+v", s)
	}
	if s := Resolve(tracks, 500, CardHold); s.InTransition || s.Next != nil {
		t.Errorf("last track: %+v", s)
	}
}

func TestOverlappingWindowClamped(t *testing.T) {
	// b starts at 12 with a 10s transition: window would start at 2, before... a starts at 0 so ok;
	// c starts at 20 with 30s transition: clamped to b's start (12).
	tracks := []config.Track{tr("a", 0, 0), tr("b", 12, 10), tr("c", 20, 30)}
	s := Resolve(tracks, 16, CardHold)
	if s.Active.Title != "b" || !s.InTransition || s.Next.Title != "c" || !near(s.TransitionProgress, 0.5) {
		t.Errorf("clamped: %+v", s)
	}
	if s := Resolve(tracks, 12, CardHold); s.TransitionProgress != 0 || !s.InTransition {
		t.Errorf("clamped start: %+v", s)
	}
}

func TestOverlayEnvelope(t *testing.T) {
	tracks := []config.Track{tr("a", 10, 0)}
	cases := []struct {
		t    float64
		want float64
	}{
		{10, 0}, {10.5, 0.5}, {11, 1}, {14, 1}, {16.9, 1}, {17.5, 0.5}, {18, 0}, {60, 0},
	}
	for _, c := range cases {
		if got := Resolve(tracks, c.t, CardHold).OverlayAlpha; !near(got, c.want) {
			t.Errorf("t=%v alpha=%v want %v", c.t, got, c.want)
		}
	}
	if got := Resolve(tracks, 5, CardHold).OverlayAlpha; got != 0 {
		t.Errorf("before first track alpha=%v", got)
	}
}

func TestOverlayHoldForeverAndCustom(t *testing.T) {
	tracks := []config.Track{tr("a", 0, 0), tr("b", 100, 10)}
	// cardHold = 0 stays at 1.0 until transition fades it out.
	for _, tc := range []struct {
		t    float64
		want float64
	}{
		{0, 0}, {0.5, 0.5}, {1, 1}, {50, 1}, {90, 1}, {95, 0.5}, {100, 0}, {101, 1}, {500, 1},
	} {
		if got := Resolve(tracks, tc.t, 0).OverlayAlpha; !near(got, tc.want) {
			t.Errorf("hold=0 t=%v alpha=%v want %v", tc.t, got, tc.want)
		}
	}
	// Custom hold = 3s: fade in [0,1], hold [1,4], fade out [4,5], hidden >= 5.
	for _, tc := range []struct {
		t    float64
		want float64
	}{
		{1, 1}, {3.9, 1}, {4.5, 0.5}, {5, 0}, {20, 0},
	} {
		if got := Resolve(tracks, tc.t, 3).OverlayAlpha; !near(got, tc.want) {
			t.Errorf("hold=3 t=%v alpha=%v want %v", tc.t, got, tc.want)
		}
	}
}

func TestOverlayFadesDuringTransition(t *testing.T) {
	tracks := []config.Track{tr("a", 0, 0), tr("b", 100, 4)}
	// Card of a is long gone (hold ended); ensure no negative/oversized alpha.
	if a := Resolve(tracks, 98, CardHold).OverlayAlpha; a < 0 || a > 1 {
		t.Errorf("alpha %v out of range", a)
	}
	tracks = []config.Track{tr("a", 0, 0), tr("b", 5, 4)} // window [1,5], progress .5 at t=3 within hold
	if a := Resolve(tracks, 3, CardHold).OverlayAlpha; !near(a, 0.5) {
		t.Errorf("alpha=%v want 0.5", a)
	}
}
