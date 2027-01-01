package timeline

import (
	"math"
	"sort"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

const (
	breakdownMinSeconds = 8.0  // consecutive non-beat seconds required to enter a breakdown
	recoverMinSeconds   = 3.0  // consecutive regular-beat seconds required to exit a breakdown
	breakdownEnterRatio = 0.62 // fraction of baseline beat score to enter breakdown
	breakdownExitRatio  = 0.78 // fraction of baseline beat score to exit breakdown
	minChangeGapSeconds = 15.0 // minimum spacing between automatic shader changes
	nextTrackBufferSec  = 15.0 // avoid automatic change right before the next track transition

	// Beat-regularity analysis parameters.
	beatCooldownSec  = 0.20 // minimum gap between detected broad-spectrum beat peaks
	beatWindowSec    = 4.0  // sliding window width centered on each 1-second bucket
	beatMinLagSec    = 0.30 // ~200 BPM fastest pulse lag for autocorrelation
	beatMaxLagSec    = 1.00 // ~60 BPM slowest pulse lag for autocorrelation
	beatSmoothSigSec = 0.04 // impulse Gaussian smoothing sigma to tolerate swing/jitter
)

// BreakdownOptions tunes sustained low-energy breakdown detection.
// Zero-valued fields fall back to DefaultBreakdownOptions.
type BreakdownOptions struct {
	MinDurationSec float64 // Consecutive low-energy seconds required to enter a breakdown (default 8.0)
	RecoverSec     float64 // Consecutive normal-energy seconds required to exit a breakdown (default 3.0)
	EnterRatio     float64 // Fraction of baseline energy to enter a breakdown (default 0.62)
	ExitRatio      float64 // Fraction of baseline energy to exit a breakdown (default 0.78)
}

// DefaultBreakdownOptions returns the default breakdown detection thresholds.
func DefaultBreakdownOptions() BreakdownOptions {
	return BreakdownOptions{
		MinDurationSec: breakdownMinSeconds,
		RecoverSec:     recoverMinSeconds,
		EnterRatio:     breakdownEnterRatio,
		ExitRatio:      breakdownExitRatio,
	}
}

func (o BreakdownOptions) withDefaults() BreakdownOptions {
	def := DefaultBreakdownOptions()
	if o.MinDurationSec <= 0 {
		o.MinDurationSec = def.MinDurationSec
	}
	if o.RecoverSec <= 0 {
		o.RecoverSec = def.RecoverSec
	}
	if o.EnterRatio <= 0 {
		o.EnterRatio = def.EnterRatio
	}
	if o.ExitRatio <= 0 {
		o.ExitRatio = def.ExitRatio
	}
	return o
}

// BreakdownSpan marks a detected low-energy breakdown interval [StartSec, EndSec).
type BreakdownSpan struct {
	StartSec       float64
	EndSec         float64
	AvgEnergy      float64 // Mean 1-second energy (0.6*RMS + 0.4*Bass) during the span
	MinEnergy      float64 // Lowest 1-second energy bucket during the span
	BaselineEnergy float64 // 60th-percentile energy used as the reference baseline
	EnergyRatio    float64 // AvgEnergy / BaselineEnergy
}

// DetectBreakdowns analyzes frame-level audio data across the entire clip and returns
// all sustained low-energy breakdown intervals.
func DetectBreakdowns(frames []audio.FrameData, fps int, opts BreakdownOptions) []BreakdownSpan {
	if fps <= 0 || len(frames) == 0 {
		return nil
	}
	energy := secondEnergy(frames, fps)
	totalDur := float64(len(frames)) / float64(fps)
	return detectBreakdownsInRange(energy, 0, totalDur, opts)
}

// BuildVisualTimeline constructs the visual shader timeline from cfg.
// When cfg.Timeline contains explicit shader cues, those cues are used directly
// (no automatic rotation or breakdown switching). Otherwise, it merges global
// visuals.params into each track and runs PlanVisuals.
func BuildVisualTimeline(cfg *config.Config, frames []audio.FrameData) []config.Track {
	if cfg == nil {
		return nil
	}

	var explicit []config.Track
	for _, ev := range cfg.Timeline {
		if ev.Shader == "" {
			continue
		}
		img := ev.Image
		if img == "" {
			img = cfg.Visuals.Image
		}
		startSec := ev.StartSec
		if ev.TransitionDuration > 0 {
			// timeline[] start marks when the transition begins; Resolve expects StartSec at completion.
			startSec += ev.TransitionDuration
		}
		explicit = append(explicit, config.Track{
			Start:              ev.Start,
			StartSec:           startSec,
			Shader:             ev.Shader,
			Image:              img,
			WaveformStyle:      ev.WaveformStyle,
			Transition:         ev.Transition,
			TransitionDuration: ev.TransitionDuration,
			Params:             config.MergeShaderParams(cfg.Visuals.Params, ev.Params),
		})
	}
	if len(explicit) > 0 {
		return explicit
	}

	merged := make([]config.Track, len(cfg.Tracks))
	for i, tr := range cfg.Tracks {
		tr.Params = config.MergeShaderParams(cfg.Visuals.Params, tr.Params)
		if tr.Image == "" {
			tr.Image = cfg.Visuals.Image
		}
		merged[i] = tr
	}
	return PlanVisuals(merged, frames, cfg.Mix.FPS, cfg.Visuals)
}

// PlanVisuals expands the user-declared tracks into a visual shader timeline that:
//   - Always changes to each track's configured shader at its StartSec (preserving its transition).
//   - Inserts calmer shaders during detected audio breakdowns when enabled.
//   - Rotates through shaders periodically when change_interval > 0 to keep visuals varied.
//
// The returned slice is ordered by StartSec and can be passed directly to renderer.New and Resolve.
func PlanVisuals(tracks []config.Track, frames []audio.FrameData, fps int, cfg config.VisualsConfig) []config.Track {
	if len(tracks) == 0 {
		return nil
	}

	changeInterval := config.DefaultVisualChangeInterval
	if cfg.ChangeInterval != nil {
		changeInterval = *cfg.ChangeInterval
	}
	transDur := config.DefaultVisualTransitionDuration
	if cfg.TransitionDuration != nil {
		transDur = *cfg.TransitionDuration
	}
	detectBreakdowns := true
	if cfg.BreakdownDetection != nil {
		detectBreakdowns = *cfg.BreakdownDetection
	}
	calmPool := cfg.CalmShaders
	if len(calmPool) == 0 {
		calmPool = config.DefaultCalmShaders
	}
	energeticPool := cfg.EnergeticShaders
	if len(energeticPool) == 0 {
		energeticPool = config.DefaultEnergeticShaders
	}

	if changeInterval <= 0 && !detectBreakdowns {
		out := make([]config.Track, len(tracks))
		copy(out, tracks)
		return out
	}

	totalDur := 0.0
	if fps > 0 && len(frames) > 0 {
		totalDur = float64(len(frames)) / float64(fps)
	}

	// Precompute 1-second energy buckets (RMS + Bass) for fast breakdown detection.
	var energy []float64
	if detectBreakdowns && fps > 0 && len(frames) > 0 {
		energy = secondEnergy(frames, fps)
	}

	calmIdx := 0
	energeticIdx := 0
	pickNext := func(pool []string, idx *int, avoid string) string {
		if len(pool) == 0 {
			return avoid
		}
		for attempt := 0; attempt < len(pool); attempt++ {
			candidate := pool[*idx%len(pool)]
			*idx++
			if candidate != avoid || len(pool) == 1 {
				return candidate
			}
		}
		return pool[0]
	}

	transitions := []string{"dissolve", "noise_dissolve", "radial", "wipe", "wipe_vertical", "wipe_diagonal", "zoom_blur", "pixelate", "swirl", "blinds", "clock"}
	transIdx := 0

	var out []config.Track
	for i, tr := range tracks {
		// Always preserve the track's own shader and incoming transition at track start.
		out = append(out, tr)

		segStart := tr.StartSec
		segEnd := totalDur
		if i+1 < len(tracks) {
			next := tracks[i+1]
			segEnd = next.StartSec - next.TransitionDuration
		}
		if segEnd <= segStart+minChangeGapSeconds+nextTrackBufferSec {
			continue
		}

		// Collect breakdown enter/exit events within this track segment.
		type cue struct {
			timeSec float64
			calm    bool
			isDrop  bool
		}
		var cues []cue
		if len(energy) > 0 {
			for _, sp := range detectBreakdownsInRange(energy, segStart, segEnd, DefaultBreakdownOptions()) {
				if sp.StartSec < segEnd-nextTrackBufferSec {
					cues = append(cues, cue{timeSec: sp.StartSec, calm: true})
				}
				if sp.EndSec < segEnd-nextTrackBufferSec {
					cues = append(cues, cue{timeSec: sp.EndSec, calm: false, isDrop: true})
				}
			}
		}

		lastShader := tr.Shader
		lastChange := segStart
		inBreakdown := false
		cueIdx := 0
		latestAllowed := segEnd - nextTrackBufferSec

		addSegment := func(at float64, shader string, dur float64) {
			if dur < 0 {
				dur = 0
			}
			// Ensure transition window doesn't precede the previous change.
			if maxDur := at - lastChange; dur > maxDur {
				dur = maxDur
			}
			seg := tr
			seg.StartSec = at
			seg.Shader = shader
			seg.Transition = transitions[transIdx%len(transitions)]
			seg.TransitionDuration = dur
			transIdx++
			out = append(out, seg)
			lastShader = shader
			lastChange = at
		}

		for {
			nextPeriodic := math.Inf(1)
			if changeInterval > 0 {
				nextPeriodic = lastChange + changeInterval
			}
			nextCueTime := math.Inf(1)
			if cueIdx < len(cues) {
				nextCueTime = cues[cueIdx].timeSec
			}

			nextTime := math.Min(nextPeriodic, nextCueTime)
			if math.IsInf(nextTime, 1) || nextTime >= latestAllowed {
				break
			}

			if nextCueTime <= nextPeriodic {
				c := cues[cueIdx]
				cueIdx++
				inBreakdown = c.calm
				if c.timeSec-lastChange < minChangeGapSeconds {
					continue
				}
				if c.calm {
					addSegment(c.timeSec, pickNext(calmPool, &calmIdx, lastShader), transDur)
				} else {
					dur := transDur
					if c.isDrop && dur > 4.0 {
						dur = 4.0
					}
					addSegment(c.timeSec, pickNext(energeticPool, &energeticIdx, lastShader), dur)
				}
			} else {
				var shader string
				if inBreakdown {
					shader = pickNext(calmPool, &calmIdx, lastShader)
				} else {
					shader = pickNext(energeticPool, &energeticIdx, lastShader)
				}
				addSegment(nextPeriodic, shader, transDur)
			}
		}
	}

	return out
}

// secondEnergy returns a per-second beat-presence score in 0..1 for breakdown detection.
// When frames carry BroadPeak (brief broad-spectrum energy peaks from audio.Analyze),
// it detects discrete peaks and scores each second by beat density and periodicity
// (autocorrelation across 60..200 BPM lags). Otherwise it falls back to weighted RawRMS/RawBass
// (or smoothed RMS/Bass for synthetic inputs that don't set BroadPeak or raw fields).
func secondEnergy(frames []audio.FrameData, fps int) []float64 {
	if fps <= 0 || len(frames) == 0 {
		return nil
	}
	hasBroadPeak := false
	for _, f := range frames {
		if f.BroadPeak > 0 {
			hasBroadPeak = true
			break
		}
	}
	if hasBroadPeak {
		return secondBeatRegularity(frames, fps)
	}

	var maxRawRMS, maxRawBass float64
	for _, f := range frames {
		if f.RawRMS > maxRawRMS {
			maxRawRMS = f.RawRMS
		}
		if f.RawBass > maxRawBass {
			maxRawBass = f.RawBass
		}
	}
	useRaw := maxRawRMS > 0 || maxRawBass > 0

	numSec := (len(frames) + fps - 1) / fps
	out := make([]float64, numSec)
	for s := 0; s < numSec; s++ {
		start := s * fps
		end := start + fps
		if end > len(frames) {
			end = len(frames)
		}
		var sum float64
		for i := start; i < end; i++ {
			var r, b float64
			if useRaw {
				if maxRawRMS > 0 {
					r = frames[i].RawRMS / maxRawRMS
				}
				if maxRawBass > 0 {
					b = frames[i].RawBass / maxRawBass
				}
			} else {
				r = frames[i].RMS
				b = frames[i].Bass
			}
			sum += 0.6*r + 0.4*b
		}
		out[s] = sum / float64(end-start)
	}
	return out
}

// secondBeatRegularity detects brief broad-spectrum peaks in frames[i].BroadPeak and
// scores each 1-second bucket by how strongly those peaks form a regular beat (60..200 BPM).
func secondBeatRegularity(frames []audio.FrameData, fps int) []float64 {
	n := len(frames)
	bp := make([]float64, n)
	for i, f := range frames {
		bp[i] = f.BroadPeak
	}

	// Pick candidate local maxima with a cooldown to avoid double-triggering one transient.
	cooldown := int(math.Round(beatCooldownSec * float64(fps)))
	if cooldown < 1 {
		cooldown = 1
	}
	type peak struct {
		idx int
		val float64
	}
	var peaks []peak
	lastIdx := -cooldown - 1
	for i := 0; i < n; i++ {
		v := bp[i]
		if v <= 0 {
			continue
		}
		prevOK := i == 0 || v >= bp[i-1]
		nextOK := i == n-1 || v > bp[i+1]
		if !prevOK || !nextOK {
			continue
		}
		if i-lastIdx >= cooldown {
			peaks = append(peaks, peak{idx: i, val: v})
			lastIdx = i
		} else if len(peaks) > 0 && v > peaks[len(peaks)-1].val {
			peaks[len(peaks)-1] = peak{idx: i, val: v}
			lastIdx = i
		}
	}

	numSec := (n + fps - 1) / fps
	out := make([]float64, numSec)
	if len(peaks) < 2 {
		return out
	}

	// Robust peak threshold: 50% of the 75th-percentile peak strength so quiet
	// breakdown ticks/shakers don't masquerade as full drum beats.
	vals := make([]float64, len(peaks))
	for i, p := range peaks {
		vals[i] = p.val
	}
	sort.Float64s(vals)
	refPeak := vals[int(float64(len(vals)-1)*0.75)]
	if refPeak <= 0 {
		return out
	}
	thresh := refPeak * 0.60

	// Build beat impulse list weighted by peak strength (capped at 1.0) and a
	// slightly smoothed impulse train for autocorrelation.
	isBeat := make([]bool, n)
	imp := make([]float64, n)
	beatStrength := make([]float64, n)
	for _, p := range peaks {
		if p.val >= thresh {
			w := p.val / refPeak
			if w > 1 {
				w = 1
			}
			isBeat[p.idx] = true
			beatStrength[p.idx] = w
			imp[p.idx] = 1.0
		}
	}

	sigma := beatSmoothSigSec * float64(fps)
	radius := int(math.Ceil(sigma * 2.5))
	kernel := make([]float64, 2*radius+1)
	for k := -radius; k <= radius; k++ {
		x := float64(k) / sigma
		kernel[k+radius] = math.Exp(-0.5 * x * x)
	}
	smooth := make([]float64, n)
	for i := 0; i < n; i++ {
		if imp[i] == 0 {
			continue
		}
		for k := -radius; k <= radius; k++ {
			j := i + k
			if j >= 0 && j < n {
				smooth[j] += kernel[k+radius]
			}
		}
	}

	halfWin := int(math.Round(beatWindowSec * 0.5 * float64(fps)))
	minLag := int(math.Round(beatMinLagSec * float64(fps)))
	maxLag := int(math.Round(beatMaxLagSec * float64(fps)))
	if minLag < 1 {
		minLag = 1
	}

	// Prefix sums of detected beats and their normalized strengths for O(1) window queries.
	beatPrefix := make([]int, n+1)
	strengthPrefix := make([]float64, n+1)
	for i := 0; i < n; i++ {
		beatPrefix[i+1] = beatPrefix[i]
		strengthPrefix[i+1] = strengthPrefix[i] + beatStrength[i]
		if isBeat[i] {
			beatPrefix[i+1]++
		}
	}

	for s := 0; s < numSec; s++ {
		center := int(math.Round((float64(s) + 0.5) * float64(fps)))
		w0 := center - halfWin
		w1 := center + halfWin
		if w0 < 0 {
			w0 = 0
		}
		if w1 > n {
			w1 = n
		}
		count := beatPrefix[w1] - beatPrefix[w0]
		if count < 2 {
			continue
		}

		// Zero-lag energy of the smoothed impulse train in [w0, w1).
		var energy0 float64
		for i := w0; i < w1; i++ {
			energy0 += smooth[i] * smooth[i]
		}
		if energy0 <= 0 {
			continue
		}

		// Peak normalized autocorrelation across 60..200 BPM lags.
		winLen := w1 - w0
		maxReg := 0.0
		for lag := minLag; lag <= maxLag && lag < winLen; lag++ {
			var corr float64
			end := w1 - lag
			for i := w0; i < end; i++ {
				corr += smooth[i] * smooth[i+lag]
			}
			// Scale up slightly to compensate for shorter overlap at larger lags.
			overlapScale := float64(winLen) / float64(winLen-lag)
			r := (corr * overlapScale) / energy0
			if r > 1 {
				r = 1
			}
			if r > maxReg {
				maxReg = r
			}
		}

		density := float64(count) / 4.0
		if density > 1 {
			density = 1
		}
		// Weight by squared relative peak strength so quiet rhythms inside breakdowns
		// separate cleanly from full broad-spectrum drum drops.
		strength := (strengthPrefix[w1] - strengthPrefix[w0]) / float64(count)
		if strength > 1 {
			strength = 1
		}
		out[s] = maxReg * density * strength * strength
	}
	return out
}

// detectBreakdownsInRange finds sustained low-energy dips relative to the segment's own baseline.
func detectBreakdownsInRange(energy []float64, segStart, segEnd float64, opts BreakdownOptions) []BreakdownSpan {
	opts = opts.withDefaults()

	s0 := int(math.Floor(segStart))
	s1 := int(math.Ceil(segEnd))
	if s0 < 0 {
		s0 = 0
	}
	if s1 > len(energy) {
		s1 = len(energy)
	}
	if s1-s0 < int(opts.MinDurationSec)+4 {
		return nil
	}

	slice := make([]float64, s1-s0)
	copy(slice, energy[s0:s1])
	sort.Float64s(slice)
	// Use 60th percentile so breakdowns inside a track don't drag the baseline down.
	baseline := slice[int(float64(len(slice)-1)*0.60)]
	if baseline < 0.08 {
		return nil
	}

	enterThresh := baseline * opts.EnterRatio
	exitThresh := baseline * opts.ExitRatio

	var spans []BreakdownSpan
	inBreakdown := false
	lowRun := 0
	highRun := 0
	breakdownStart := 0.0

	addSpan := func(start, end float64) {
		if end <= start {
			return
		}
		i0 := int(math.Floor(start))
		i1 := int(math.Ceil(end))
		if i0 < s0 {
			i0 = s0
		}
		if i1 > s1 {
			i1 = s1
		}
		sum := 0.0
		minE := math.Inf(1)
		count := 0
		for i := i0; i < i1; i++ {
			e := energy[i]
			sum += e
			if e < minE {
				minE = e
			}
			count++
		}
		avgE := 0.0
		if count > 0 {
			avgE = sum / float64(count)
		} else {
			minE = 0
		}
		spans = append(spans, BreakdownSpan{
			StartSec:       start,
			EndSec:         end,
			AvgEnergy:      avgE,
			MinEnergy:      minE,
			BaselineEnergy: baseline,
			EnergyRatio:    avgE / baseline,
		})
	}

	for s := s0; s < s1; s++ {
		e := energy[s]
		if !inBreakdown {
			if e < enterThresh {
				lowRun++
				if float64(lowRun) >= opts.MinDurationSec {
					inBreakdown = true
					breakdownStart = float64(s-lowRun+1) + 0.5
					highRun = 0
				}
			} else {
				lowRun = 0
			}
		} else {
			if e >= exitThresh {
				highRun++
				if float64(highRun) >= opts.RecoverSec {
					end := float64(s - highRun + 1)
					addSpan(breakdownStart, end)
					inBreakdown = false
					lowRun = 0
				}
			} else {
				highRun = 0
			}
		}
	}
	if inBreakdown {
		addSpan(breakdownStart, float64(s1))
	}
	return spans
}
