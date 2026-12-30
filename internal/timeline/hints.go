package timeline

import (
	"fmt"
	"math"
	"os"

	"gopkg.in/yaml.v3"
)

// HintsFile is the serialized breakdown-analysis hint document written by `mixvis analyze`.
// It captures detected low-energy intervals and detection parameters so a future generator
// can build a mix.yaml timeline from these cues.
type HintsFile struct {
	Audio       string          `yaml:"audio"`
	Duration    string          `yaml:"duration"`
	DurationSec float64         `yaml:"duration_sec"`
	FPS         int             `yaml:"fps"`
	Options     HintOptions     `yaml:"options"`
	Breakdowns  []BreakdownHint `yaml:"breakdowns"`
}

// HintOptions records the breakdown detection parameters used to generate the hints.
type HintOptions struct {
	MinDurationSec float64 `yaml:"min_duration_sec"`
	RecoverSec     float64 `yaml:"recover_sec"`
	EnterRatio     float64 `yaml:"enter_ratio"`
	ExitRatio      float64 `yaml:"exit_ratio"`
}

// BreakdownHint describes a single detected breakdown interval in both human-readable
// timestamp and numeric forms.
type BreakdownHint struct {
	Start          string  `yaml:"start"`
	End            string  `yaml:"end"`
	StartSec       float64 `yaml:"start_sec"`
	EndSec         float64 `yaml:"end_sec"`
	DurationSec    float64 `yaml:"duration_sec"`
	AvgEnergy      float64 `yaml:"avg_energy"`
	MinEnergy      float64 `yaml:"min_energy"`
	BaselineEnergy float64 `yaml:"baseline_energy"`
	EnergyRatio    float64 `yaml:"energy_ratio"`
}

// BuildHints converts detected BreakdownSpan intervals into a serializable HintsFile.
func BuildHints(audioPath string, durationSec float64, fps int, opts BreakdownOptions, spans []BreakdownSpan) *HintsFile {
	opts = opts.withDefaults()
	breakdowns := make([]BreakdownHint, 0, len(spans))
	for _, sp := range spans {
		breakdowns = append(breakdowns, BreakdownHint{
			Start:          FormatTimestamp(sp.StartSec),
			End:            FormatTimestamp(sp.EndSec),
			StartSec:       round2(sp.StartSec),
			EndSec:         round2(sp.EndSec),
			DurationSec:    round2(sp.EndSec - sp.StartSec),
			AvgEnergy:      round3(sp.AvgEnergy),
			MinEnergy:      round3(sp.MinEnergy),
			BaselineEnergy: round3(sp.BaselineEnergy),
			EnergyRatio:    round3(sp.EnergyRatio),
		})
	}
	return &HintsFile{
		Audio:       audioPath,
		Duration:    FormatTimestamp(durationSec),
		DurationSec: round2(durationSec),
		FPS:         fps,
		Options:     HintOptions(opts),
		Breakdowns:  breakdowns,
	}
}

// MarshalYAMLBytes encodes the hints document as YAML.
func (h *HintsFile) MarshalYAMLBytes() ([]byte, error) {
	b, err := yaml.Marshal(h)
	if err != nil {
		return nil, fmt.Errorf("marshal hints yaml: %w", err)
	}
	return b, nil
}

// WriteHintsFile writes h as YAML to path.
func WriteHintsFile(path string, h *HintsFile) error {
	b, err := h.MarshalYAMLBytes()
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, b, 0o644); err != nil {
		return fmt.Errorf("write hints %q: %w", path, err)
	}
	return nil
}

// FormatTimestamp renders seconds as "MM:SS" or "HH:MM:SS" (with one decimal place when fractional).
func FormatTimestamp(sec float64) string {
	if sec < 0 || math.IsNaN(sec) || math.IsInf(sec, 0) {
		sec = 0
	}
	// Round to nearest tenth of a second to avoid ".999" artifacts.
	tenths := int64(math.Round(sec * 10))
	frac := tenths % 10
	totalSec := tenths / 10
	hours := totalSec / 3600
	mins := (totalSec % 3600) / 60
	secs := totalSec % 60

	if hours > 0 {
		if frac > 0 {
			return fmt.Sprintf("%02d:%02d:%02d.%d", hours, mins, secs, frac)
		}
		return fmt.Sprintf("%02d:%02d:%02d", hours, mins, secs)
	}
	if frac > 0 {
		return fmt.Sprintf("%02d:%02d.%d", mins, secs, frac)
	}
	return fmt.Sprintf("%02d:%02d", mins, secs)
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func round3(v float64) float64 {
	return math.Round(v*1000) / 1000
}
