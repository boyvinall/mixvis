package timeline

import "mixvis/internal/config"

// State represents the resolved visual state at a single frame timestamp.
type State struct {
	Active             config.Track  // Primary track currently playing
	Next               *config.Track // Incoming track when inside a transition window
	InTransition       bool
	TransitionProgress float64 // 0.0 (all Active) -> 1.0 (all Next)
	TransitionMode     string  // e.g. "dissolve", "noise_dissolve"
	OverlayAlpha       float64 // 0.0 -> 1.0 alpha for track info / album art card
}

// Overlay card envelope, measured from the active track's start.
const (
	CardFadeIn  = 1.0                         // seconds to fade in
	CardHold    = config.DefaultTrackDuration // default seconds at full alpha
	CardFadeOut = 1.0                         // seconds to fade out
)

// Resolve computes the active shader(s), transition progress, and overlay alpha at timeSec.
// cardHold is how many seconds the track card stays at full alpha after fading in;
// 0 keeps the card visible until the next track (fading out during any transition).
//
// Convention: a track's transition_duration runs leading UP TO the track's own StartSec
// (i.e. [track.StartSec - track.TransitionDuration, track.StartSec]) while the previous
// track is still Active. If the window would begin before the active track itself started
// (overlapping transitions), it is clamped to the active track's start. Times before the
// first track's start resolve to the first track.
func Resolve(tracks []config.Track, timeSec, cardHold float64) State {
	if len(tracks) == 0 {
		return State{}
	}

	activeIdx := 0
	for i := 1; i < len(tracks); i++ {
		if timeSec >= tracks[i].StartSec {
			activeIdx = i
		} else {
			break
		}
	}

	active := tracks[activeIdx]
	state := State{Active: active}

	if activeIdx+1 < len(tracks) {
		next := tracks[activeIdx+1]
		if next.TransitionDuration > 0 {
			windowStart := next.StartSec - next.TransitionDuration
			if windowStart < active.StartSec {
				windowStart = active.StartSec
			}
			window := next.StartSec - windowStart
			if window > 0 && timeSec >= windowStart && timeSec < next.StartSec {
				state.Next = &next
				state.InTransition = true
				state.TransitionProgress = clamp01((timeSec - windowStart) / window)
				state.TransitionMode = next.Transition
			}
		}
	}

	state.OverlayAlpha = overlayAlpha(timeSec-active.StartSec, cardHold)
	if state.InTransition {
		// Fade the outgoing card away as the visuals dissolve to the next track.
		state.OverlayAlpha *= 1 - state.TransitionProgress
	}
	return state
}

// overlayAlpha is the fade-in / hold / fade-out envelope at dt seconds after track start.
// When hold is 0, the card stays at full alpha indefinitely after fading in.
func overlayAlpha(dt, hold float64) float64 {
	switch {
	case dt < 0:
		return 0
	case dt < CardFadeIn:
		return smooth(dt / CardFadeIn)
	case hold == 0 || dt < CardFadeIn+hold:
		return 1
	case dt < CardFadeIn+hold+CardFadeOut:
		return smooth(1 - (dt-CardFadeIn-hold)/CardFadeOut)
	}
	return 0
}

func smooth(x float64) float64 {
	x = clamp01(x)
	return x * x * (3 - 2*x)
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
