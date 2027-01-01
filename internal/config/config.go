package config

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

// Config is the root declarative specification loaded from mix.yaml.
type Config struct {
	Mix      MixConfig       `yaml:"mix"`
	Overlay  OverlayConfig   `yaml:"overlay"`
	Visuals  VisualsConfig   `yaml:"visuals"`
	Tracks   []Track         `yaml:"tracks"`
	Timeline []TimelineEvent `yaml:"timeline"` // Optional explicit shader/waveform/transition timeline
}

// ParamConfig controls the min/max range and optional audio reactivity of a single
// shader parameter uniform (uParam1, uParam2, or uParam3).
type ParamConfig struct {
	Min           *float64 `yaml:"min"`            // Lower bound in 0..1 (default 0)
	Max           *float64 `yaml:"max"`            // Upper bound in 0..1 (default 1)
	AudioReactive *bool    `yaml:"audio_reactive"` // Modulate value with audio signal (default false)
	AudioSource   string   `yaml:"audio_source"`   // "bass", "mid", "high", "rms", or "beat"
}

// ShaderParams configures uParam1, uParam2, and uParam3 for a visual segment or globally.
type ShaderParams struct {
	Param1 *ParamConfig `yaml:"param1"`
	Param2 *ParamConfig `yaml:"param2"`
	Param3 *ParamConfig `yaml:"param3"`
}

// MergeShaderParams returns a new ShaderParams where non-nil fields in override replace base.
func MergeShaderParams(base, override *ShaderParams) *ShaderParams {
	if base == nil && override == nil {
		return nil
	}
	out := &ShaderParams{}
	if base != nil {
		out.Param1 = cloneParamConfig(base.Param1)
		out.Param2 = cloneParamConfig(base.Param2)
		out.Param3 = cloneParamConfig(base.Param3)
	}
	if override != nil {
		if override.Param1 != nil {
			out.Param1 = mergeParamConfig(out.Param1, override.Param1)
		}
		if override.Param2 != nil {
			out.Param2 = mergeParamConfig(out.Param2, override.Param2)
		}
		if override.Param3 != nil {
			out.Param3 = mergeParamConfig(out.Param3, override.Param3)
		}
	}
	return out
}

func cloneParamConfig(p *ParamConfig) *ParamConfig {
	if p == nil {
		return nil
	}
	c := *p
	if p.Min != nil {
		v := *p.Min
		c.Min = &v
	}
	if p.Max != nil {
		v := *p.Max
		c.Max = &v
	}
	if p.AudioReactive != nil {
		v := *p.AudioReactive
		c.AudioReactive = &v
	}
	return &c
}

func mergeParamConfig(base, override *ParamConfig) *ParamConfig {
	out := cloneParamConfig(base)
	if out == nil {
		return cloneParamConfig(override)
	}
	if override.Min != nil {
		v := *override.Min
		out.Min = &v
	}
	if override.Max != nil {
		v := *override.Max
		out.Max = &v
	}
	if override.AudioReactive != nil {
		v := *override.AudioReactive
		out.AudioReactive = &v
	}
	if override.AudioSource != "" {
		out.AudioSource = override.AudioSource
	}
	return out
}

// TimelineEvent declares an explicit cue on the visual/waveform timeline.
// When timeline entries specify shaders, they replace automatic shader rotation.
type TimelineEvent struct {
	Start              string        `yaml:"start"`               // "SS", "MM:SS", or "HH:MM:SS"
	Shader             string        `yaml:"shader"`              // Optional shader path or embedded name
	Image              string        `yaml:"image"`               // Optional image path bound to uImage
	WaveformStyle      string        `yaml:"waveform_style"`      // Optional waveform style change at this timestamp
	Transition         string        `yaml:"transition"`          // dissolve, noise_dissolve, radial, wipe, wipe_vertical, wipe_diagonal, zoom_blur, pixelate, swirl, blinds, or clock (optionally clock:N)
	TransitionDuration float64       `yaml:"transition_duration"` // Seconds starting at start
	Params             *ShaderParams `yaml:"params"`              // Optional per-cue shader parameter overrides
	StartSec           float64       `yaml:"-"`                   // Parsed timestamp in seconds
}

// MixConfig defines input/output media paths and video render parameters.
type MixConfig struct {
	Audio  string `yaml:"audio"`
	Output string `yaml:"output"`
	Width  int    `yaml:"width"`
	Height int    `yaml:"height"`
	FPS    int    `yaml:"fps"`
}

// DefaultTrackDuration is the default number of seconds a track card stays at full opacity.
const DefaultTrackDuration = 6.0

// DefaultWaveformChangeInterval is the default cycle interval when waveform_styles has multiple entries.
const DefaultWaveformChangeInterval = 60.0

// DefaultWaveformCycleStyles lists the visible waveform styles rotated when
// waveform_change_interval > 0 and waveform_styles is omitted.
var DefaultWaveformCycleStyles = []string{
	"mirrored_bars",
	"line",
	"bars",
	"circular",
	"spectrum",
}

// OverlayConfig controls waveform and track card presentation.
type OverlayConfig struct {
	WaveformStyle          string   `yaml:"waveform_style"`           // mirrored_bars, line, bars, circular, spectrum, or none
	WaveformStyles         []string `yaml:"waveform_styles"`          // Optional pool of styles to rotate over time
	WaveformChangeInterval *float64 `yaml:"waveform_change_interval"` // Seconds between automatic style changes (0 = off)
	Position               string   `yaml:"position"`                 // e.g. "bottom", "top"
	FontPath               string   `yaml:"font_path"`                // Optional TTF/OTF path for track text
	TrackDuration          *float64 `yaml:"track_duration"`           // Seconds track card stays visible (0 = until next track)
}

// ResolveWaveformStyle returns the waveform style active at timestamp t (in seconds)
// for the given track. Per-track overrides take precedence over time-based rotation.
func (o OverlayConfig) ResolveWaveformStyle(t float64, track Track) string {
	if track.WaveformStyle != "" {
		return track.WaveformStyle
	}
	interval := 0.0
	if o.WaveformChangeInterval != nil {
		interval = *o.WaveformChangeInterval
	}
	if interval > 0 {
		pool := o.WaveformStyles
		if len(pool) == 0 {
			pool = DefaultWaveformCycleStyles
		}
		if t < 0 {
			t = 0
		}
		idx := int(math.Floor(t/interval)) % len(pool)
		return pool[idx]
	}
	if o.WaveformStyle != "" {
		return o.WaveformStyle
	}
	return "mirrored_bars"
}

func isValidWaveformStyle(style string) bool {
	switch style {
	case "mirrored_bars", "line", "bars", "circular", "spectrum", "none":
		return true
	default:
		return false
	}
}

// MaxClockSpokes is the maximum spoke count supported by a "clock:N" transition specifier.
const MaxClockSpokes = 32

// ParseTransition parses a transition specifier (e.g. "clock" or "clock:3") into its
// base mode name and optional parameter count (default 1).
func ParseTransition(spec string) (mode string, count int, err error) {
	base, rawArg, hasArg := strings.Cut(spec, ":")
	switch base {
	case "dissolve", "noise_dissolve", "radial", "wipe", "wipe_vertical", "wipe_diagonal", "zoom_blur", "pixelate", "swirl", "blinds", "clock":
	default:
		return "", 0, fmt.Errorf("transition %q must be dissolve, noise_dissolve, radial, wipe, wipe_vertical, wipe_diagonal, zoom_blur, pixelate, swirl, blinds, or clock (optionally clock:N)", spec)
	}
	if !hasArg {
		return base, 1, nil
	}
	if base != "clock" {
		return "", 0, fmt.Errorf("transition %q: count suffix is only supported for clock", spec)
	}
	n, convErr := strconv.Atoi(rawArg)
	if convErr != nil || n < 1 || n > MaxClockSpokes {
		return "", 0, fmt.Errorf("transition %q: spoke count must be an integer between 1 and %d", spec, MaxClockSpokes)
	}
	return base, n, nil
}

// Default visual variation settings.
const (
	DefaultVisualChangeInterval     = 60.0
	DefaultVisualTransitionDuration = 6.0
	DefaultVignette                 = 0.35
)

// DefaultCalmShaders lists built-in shaders suited to breakdowns and low-energy passages.
var DefaultCalmShaders = []string{
	"aurora_nebula.frag",
	"metaballs.frag",
	"starfield.frag",
	"oscilloscope.frag",
	"ember_gate.frag",
	"liquid_chrome.frag",
	"caustics.frag",
	"volumetric_clouds.frag",
	"reaction_diffusion.frag",
	"oil_slick.frag",
	"accretion_disk.frag",
	"water_ripples.frag",
	"sacred_mandala.frag",
	"flow_ribbons.frag",
	"stained_glass.frag",
	"halftone_dots.frag",
	"strange_attractor.frag",
	"hyperbolic_tile.frag",
	"rainbow_prism.frag",
}

// DefaultEnergeticShaders lists built-in shaders suited to higher-energy grooves and drops.
var DefaultEnergeticShaders = []string{
	"neon_grid.frag",
	"fractal_tunnel.frag",
	"plasma_rings.frag",
	"voronoi_cells.frag",
	"wireframe_terrain.frag",
	"kaleidoscope.frag",
	"raymarched_shapes.frag",
	"arena_lasers.frag",
	"monolith_corridor.frag",
	"downspiral.frag",
	"gyroid_tunnel.frag",
	"apollonian_fractal.frag",
	"hex_circuit.frag",
	"radial_hud.frag",
	"milkdrop_trails.frag",
	"truchet_weave.frag",
	"moire_grid.frag",
	"mandelbox_flythrough.frag",
	"kifs_crystal.frag",
	"crt_scanline_matrix.frag",
	"video_synth.frag",
	"neon_ocean.frag",
	"menger_sponge.frag",
	"solar_flare.frag",
	"lightning_arcs.frag",
	"matrix_rain.frag",
	"isometric_city.frag",
	"op_art_wave.frag",
	"hyperspace_stars.frag",
	"bouncing_ball.frag",
	"pulsing_checkerboard.frag",
	"prism_rings.frag",
	"rave_eye.frag",
	"acid_smiley.frag",
	"speaker_wall.frag",
}

// ResolveWaveformStyle returns the waveform style active at timestamp t (in seconds).
// Explicit timeline waveform_style cues take precedence over per-track and overlay rotation rules.
// For timeline cues that also specify a shader and transition_duration > 0, the new waveform
// style takes effect once the transition completes (start + transition_duration).
func (c *Config) ResolveWaveformStyle(t float64, track Track) string {
	var cueStyle string
	for _, ev := range c.Timeline {
		if ev.WaveformStyle == "" {
			continue
		}
		if ev.StartSec > t {
			break
		}
		effectiveStart := ev.StartSec
		if ev.Shader != "" && ev.TransitionDuration > 0 {
			effectiveStart += ev.TransitionDuration
		}
		if effectiveStart <= t {
			cueStyle = ev.WaveformStyle
		}
	}
	if cueStyle != "" {
		return cueStyle
	}
	return c.Overlay.ResolveWaveformStyle(t, track)
}

// VisualsConfig controls automatic mid-track shader changes and breakdown detection.
type VisualsConfig struct {
	ChangeInterval     *float64      `yaml:"change_interval"`     // Max seconds between shader changes (0 = track changes only)
	TransitionDuration *float64      `yaml:"transition_duration"` // Cross-fade seconds for automatic shader changes
	BreakdownDetection *bool         `yaml:"breakdown_detection"` // Switch to calmer shaders during audio breakdowns
	Vignette           *float64      `yaml:"vignette"`            // Edge-softening vignette strength 0..1 (0 = off)
	CalmShaders        []string      `yaml:"calm_shaders"`        // Optional override pool for breakdowns
	EnergeticShaders   []string      `yaml:"energetic_shaders"`   // Optional override pool for energetic sections
	Params             *ShaderParams `yaml:"params"`              // Optional global defaults for uParam1..3
	Image              string        `yaml:"image"`               // Optional default image path bound to uImage
}

// Track describes a single track segment, its visual shader, and incoming transition.
type Track struct {
	Start              string        `yaml:"start"` // "MM:SS" or "HH:MM:SS"
	Artist             string        `yaml:"artist"`
	Title              string        `yaml:"title"`
	Art                string        `yaml:"art"`
	Shader             string        `yaml:"shader"`
	Image              string        `yaml:"image"`               // Optional image path bound to uImage
	WaveformStyle      string        `yaml:"waveform_style"`      // Optional per-track waveform style override
	Transition         string        `yaml:"transition"`          // e.g. "dissolve", "noise_dissolve"
	TransitionDuration float64       `yaml:"transition_duration"` // Seconds
	Params             *ShaderParams `yaml:"params"`              // Optional per-track shader parameter overrides
	StartSec           float64       `yaml:"-"`                   // Parsed timestamp in seconds
}

// Load reads, parses, applies defaults, and validates a mixvis YAML config file.
func Load(path string) (*Config, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %q: %w", path, err)
	}

	var cfg Config
	if err := yaml.Unmarshal(b, &cfg); err != nil {
		return nil, fmt.Errorf("parse config %q: %w", path, err)
	}

	applyDefaults(&cfg)

	for i := range cfg.Tracks {
		sec, err := ParseTimestamp(cfg.Tracks[i].Start)
		if err != nil {
			return nil, fmt.Errorf("track %d (%q) invalid start %q: %w", i, cfg.Tracks[i].Title, cfg.Tracks[i].Start, err)
		}
		cfg.Tracks[i].StartSec = sec
	}
	for i := range cfg.Timeline {
		sec, err := ParseTimestamp(cfg.Timeline[i].Start)
		if err != nil {
			return nil, fmt.Errorf("timeline[%d] invalid start %q: %w", i, cfg.Timeline[i].Start, err)
		}
		cfg.Timeline[i].StartSec = sec
	}

	if err := validate(&cfg); err != nil {
		return nil, err
	}

	absPath, err := filepath.Abs(path)
	if err != nil {
		return nil, fmt.Errorf("resolve config path %q: %w", path, err)
	}
	resolvePaths(&cfg, filepath.Dir(absPath))

	return &cfg, nil
}

func resolvePaths(cfg *Config, baseDir string) {
	cfg.Mix.Audio = resolvePath(baseDir, cfg.Mix.Audio)
	cfg.Mix.Output = resolvePath(baseDir, cfg.Mix.Output)
	cfg.Overlay.FontPath = resolvePath(baseDir, cfg.Overlay.FontPath)
	cfg.Visuals.Image = resolvePath(baseDir, cfg.Visuals.Image)
	for i := range cfg.Tracks {
		cfg.Tracks[i].Art = resolvePath(baseDir, cfg.Tracks[i].Art)
		cfg.Tracks[i].Shader = resolvePath(baseDir, cfg.Tracks[i].Shader)
		cfg.Tracks[i].Image = resolvePath(baseDir, cfg.Tracks[i].Image)
	}
	for i := range cfg.Timeline {
		cfg.Timeline[i].Shader = resolvePath(baseDir, cfg.Timeline[i].Shader)
		cfg.Timeline[i].Image = resolvePath(baseDir, cfg.Timeline[i].Image)
	}
}

func resolvePath(baseDir, p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(baseDir, p)
}

func applyDefaults(cfg *Config) {
	if cfg.Mix.Width == 0 {
		cfg.Mix.Width = 1920
	}
	if cfg.Mix.Height == 0 {
		cfg.Mix.Height = 1080
	}
	if cfg.Mix.FPS == 0 {
		cfg.Mix.FPS = 60
	}
	if cfg.Overlay.WaveformStyle == "" {
		cfg.Overlay.WaveformStyle = "mirrored_bars"
	}
	if cfg.Overlay.WaveformChangeInterval == nil && len(cfg.Overlay.WaveformStyles) > 1 {
		v := DefaultWaveformChangeInterval
		cfg.Overlay.WaveformChangeInterval = &v
	}
	if cfg.Overlay.Position == "" {
		cfg.Overlay.Position = "bottom"
	}
	if cfg.Overlay.TrackDuration == nil {
		d := DefaultTrackDuration
		cfg.Overlay.TrackDuration = &d
	}
	if cfg.Visuals.ChangeInterval == nil {
		v := DefaultVisualChangeInterval
		cfg.Visuals.ChangeInterval = &v
	}
	if cfg.Visuals.TransitionDuration == nil {
		v := DefaultVisualTransitionDuration
		cfg.Visuals.TransitionDuration = &v
	}
	if cfg.Visuals.BreakdownDetection == nil {
		b := true
		cfg.Visuals.BreakdownDetection = &b
	}
	if cfg.Visuals.Vignette == nil {
		v := DefaultVignette
		cfg.Visuals.Vignette = &v
	}
	if len(cfg.Visuals.CalmShaders) == 0 {
		cfg.Visuals.CalmShaders = append([]string(nil), DefaultCalmShaders...)
	}
	if len(cfg.Visuals.EnergeticShaders) == 0 {
		cfg.Visuals.EnergeticShaders = append([]string(nil), DefaultEnergeticShaders...)
	}
	for i := range cfg.Tracks {
		if cfg.Tracks[i].Transition == "" {
			cfg.Tracks[i].Transition = "dissolve"
		}
	}
	for i := range cfg.Timeline {
		if cfg.Timeline[i].Transition == "" {
			cfg.Timeline[i].Transition = "dissolve"
		}
	}
}

func validate(cfg *Config) error {
	if cfg.Mix.Audio == "" {
		return fmt.Errorf("mix.audio is required")
	}
	if cfg.Mix.Output == "" {
		return fmt.Errorf("mix.output is required")
	}
	if cfg.Mix.Width <= 0 || cfg.Mix.Height <= 0 || cfg.Mix.FPS <= 0 {
		return fmt.Errorf("mix dimensions (%dx%d) and fps (%d) must be positive", cfg.Mix.Width, cfg.Mix.Height, cfg.Mix.FPS)
	}
	if len(cfg.Tracks) == 0 {
		return fmt.Errorf("at least one track is required")
	}
	if !isValidWaveformStyle(cfg.Overlay.WaveformStyle) {
		return fmt.Errorf("overlay.waveform_style %q must be mirrored_bars, line, bars, circular, spectrum, or none", cfg.Overlay.WaveformStyle)
	}
	for i, s := range cfg.Overlay.WaveformStyles {
		if !isValidWaveformStyle(s) {
			return fmt.Errorf("overlay.waveform_styles[%d] %q must be mirrored_bars, line, bars, circular, spectrum, or none", i, s)
		}
	}
	if cfg.Overlay.WaveformChangeInterval != nil && *cfg.Overlay.WaveformChangeInterval < 0 {
		return fmt.Errorf("overlay.waveform_change_interval must be >= 0")
	}
	switch cfg.Overlay.Position {
	case "bottom", "top":
	default:
		return fmt.Errorf("overlay.position %q must be bottom or top", cfg.Overlay.Position)
	}
	if cfg.Overlay.TrackDuration != nil && *cfg.Overlay.TrackDuration < 0 {
		return fmt.Errorf("overlay.track_duration must be >= 0")
	}
	if cfg.Visuals.ChangeInterval != nil && *cfg.Visuals.ChangeInterval < 0 {
		return fmt.Errorf("visuals.change_interval must be >= 0")
	}
	if cfg.Visuals.TransitionDuration != nil && *cfg.Visuals.TransitionDuration < 0 {
		return fmt.Errorf("visuals.transition_duration must be >= 0")
	}
	if cfg.Visuals.Vignette != nil && (*cfg.Visuals.Vignette < 0 || *cfg.Visuals.Vignette > 1) {
		return fmt.Errorf("visuals.vignette must be between 0 and 1")
	}
	if err := validateShaderParams("visuals.params", cfg.Visuals.Params); err != nil {
		return err
	}
	for i, tr := range cfg.Tracks {
		if _, _, err := ParseTransition(tr.Transition); err != nil {
			return fmt.Errorf("track %d (%q): %w", i, tr.Title, err)
		}
		if tr.WaveformStyle != "" && !isValidWaveformStyle(tr.WaveformStyle) {
			return fmt.Errorf("track %d (%q): waveform_style %q must be mirrored_bars, line, bars, circular, spectrum, or none", i, tr.Title, tr.WaveformStyle)
		}
		if tr.TransitionDuration < 0 {
			return fmt.Errorf("track %d (%q): transition_duration must be >= 0", i, tr.Title)
		}
		if tr.StartSec < 0 {
			return fmt.Errorf("track %d (%q): start must be >= 0", i, tr.Title)
		}
		if err := validateShaderParams(fmt.Sprintf("track %d (%q).params", i, tr.Title), tr.Params); err != nil {
			return err
		}
	}
	for i := 1; i < len(cfg.Tracks); i++ {
		if cfg.Tracks[i].StartSec < cfg.Tracks[i-1].StartSec {
			return fmt.Errorf("tracks must be ordered by start time (track %d starts before track %d)", i, i-1)
		}
	}
	for i, ev := range cfg.Timeline {
		if _, _, err := ParseTransition(ev.Transition); err != nil {
			return fmt.Errorf("timeline[%d]: %w", i, err)
		}
		if ev.WaveformStyle != "" && !isValidWaveformStyle(ev.WaveformStyle) {
			return fmt.Errorf("timeline[%d]: waveform_style %q must be mirrored_bars, line, bars, circular, spectrum, or none", i, ev.WaveformStyle)
		}
		if ev.TransitionDuration < 0 {
			return fmt.Errorf("timeline[%d]: transition_duration must be >= 0", i)
		}
		if ev.StartSec < 0 {
			return fmt.Errorf("timeline[%d]: start must be >= 0", i)
		}
		if err := validateShaderParams(fmt.Sprintf("timeline[%d].params", i), ev.Params); err != nil {
			return err
		}
	}
	for i := 1; i < len(cfg.Timeline); i++ {
		if cfg.Timeline[i].StartSec < cfg.Timeline[i-1].StartSec {
			return fmt.Errorf("timeline entries must be ordered by start time (entry %d starts before entry %d)", i, i-1)
		}
	}
	return validateShaderCoverage(cfg)
}

// validateShaderCoverage ensures every render has a shader: either a timeline cue sets one, or every track does.
func validateShaderCoverage(cfg *Config) error {
	prevDone := -1.0
	hasCueShader := false
	for i, ev := range cfg.Timeline {
		if ev.Shader == "" {
			continue
		}
		hasCueShader = true
		done := ev.StartSec + ev.TransitionDuration
		if done <= prevDone {
			return fmt.Errorf("timeline[%d]: start + transition_duration (%gs) must be after the previous shader cue completes (%gs)", i, done, prevDone)
		}
		prevDone = done
	}
	if hasCueShader {
		return nil
	}
	for i, tr := range cfg.Tracks {
		if tr.Shader == "" {
			return fmt.Errorf("track %d (%q): shader is required when no timeline cue sets one", i, tr.Title)
		}
	}
	return nil
}

func validateShaderParams(scope string, sp *ShaderParams) error {
	if sp == nil {
		return nil
	}
	entries := []struct {
		name string
		cfg  *ParamConfig
	}{
		{"param1", sp.Param1},
		{"param2", sp.Param2},
		{"param3", sp.Param3},
	}
	for _, e := range entries {
		if e.cfg == nil {
			continue
		}
		minVal := 0.0
		maxVal := 1.0
		if e.cfg.Min != nil {
			minVal = *e.cfg.Min
		}
		if e.cfg.Max != nil {
			maxVal = *e.cfg.Max
		}
		if minVal < 0 || minVal > 1 {
			return fmt.Errorf("%s.%s.min must be between 0 and 1", scope, e.name)
		}
		if maxVal < 0 || maxVal > 1 {
			return fmt.Errorf("%s.%s.max must be between 0 and 1", scope, e.name)
		}
		if minVal > maxVal {
			return fmt.Errorf("%s.%s.min (%g) must be <= max (%g)", scope, e.name, minVal, maxVal)
		}
		switch e.cfg.AudioSource {
		case "", "bass", "mid", "high", "rms", "beat":
		default:
			return fmt.Errorf("%s.%s.audio_source %q must be bass, mid, high, rms, or beat", scope, e.name, e.cfg.AudioSource)
		}
	}
	return nil
}

// ParseTimestamp converts "SS", "MM:SS", or "HH:MM:SS" (with optional fractional seconds) to seconds.
// Minutes and seconds in multi-part forms must be < 60; negative values are rejected.
func ParseTimestamp(s string) (float64, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, fmt.Errorf("empty timestamp")
	}
	parts := strings.Split(s, ":")
	if len(parts) > 3 {
		return 0, fmt.Errorf("expected SS, MM:SS, or HH:MM:SS")
	}
	total := 0.0
	for i, p := range parts {
		last := i == len(parts)-1
		var v float64
		if last {
			f, err := strconv.ParseFloat(p, 64)
			if err != nil {
				return 0, err
			}
			v = f
		} else {
			n, err := strconv.Atoi(p)
			if err != nil {
				return 0, err
			}
			v = float64(n)
		}
		if v < 0 || math.IsNaN(v) || math.IsInf(v, 0) {
			return 0, fmt.Errorf("invalid component %q", p)
		}
		if len(parts) > 1 && i > 0 && v >= 60 {
			return 0, fmt.Errorf("component %q must be < 60", p)
		}
		total = total*60 + v
	}
	return total, nil
}
