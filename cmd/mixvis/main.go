package main

import (
	"context"
	"fmt"
	"log"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/urfave/cli/v3"

	"mixvis/internal/audio"
	"mixvis/internal/config"
	"mixvis/internal/encoder"
	"mixvis/internal/overlay"
	"mixvis/internal/renderer"
	"mixvis/internal/timeline"
)

var version = "dev"

// FrameJob carries one rendered frame through the Stage 1 -> Stage 2 -> Stage 3 pipeline.
type FrameJob struct {
	Index         int
	TimeSec       float64
	Audio         audio.FrameData
	Track         config.Track
	TrackAlpha    float64
	WaveformStyle string
	Pixels        *[]byte // Pooled width*height*4 RGBA buffer
}

func init() {
	// OpenGL / GLFW calls must stay pinned to the main OS thread.
	runtime.LockOSThread()
}

func main() {
	if err := newApp().Run(context.Background(), os.Args); err != nil {
		log.Fatal(err)
	}
}

func newApp() *cli.Command {
	return &cli.Command{
		Name:    "mixvis",
		Usage:   "Render audio-reactive visual videos for DJ mixes",
		Version: version,
		Commands: []*cli.Command{
			analyzeCommand(),
		},
		Flags: []cli.Flag{
			&cli.StringFlag{
				Name:  "config",
				Value: "mix.yaml",
				Usage: "path to mix YAML configuration",
			},
			&cli.BoolFlag{
				Name:  "dry-run",
				Usage: "validate config and print timeline summary without rendering",
			},
			&cli.Float64Flag{
				Name:  "start",
				Value: 0,
				Usage: "preview start offset in seconds",
			},
			&cli.Float64Flag{
				Name:  "duration",
				Value: 0,
				Usage: "preview duration in seconds (0 = to the end)",
			},
			&cli.StringFlag{
				Name:  "codec",
				Value: encoder.DefaultCodec,
				Usage: "video encoder codec (libx264, h264_videotoolbox, h264_nvenc)",
			},
			&cli.BoolFlag{
				Name:  "pbo",
				Usage: "use double-buffered OpenGL PBO async readback",
			},
			&cli.BoolFlag{
				Name:  "software-test",
				Usage: "render a synthetic color-ramp video (no GL/overlay) to verify encoding; uses a generated test WAV if the audio file is missing (default 5s)",
			},
		},
		Action: func(ctx context.Context, cmd *cli.Command) error {
			configPath := cmd.String("config")
			dryRun := cmd.Bool("dry-run")
			startSec := cmd.Float64("start")
			duration := cmd.Float64("duration")
			codec := cmd.String("codec")
			usePBO := cmd.Bool("pbo")
			softwareTest := cmd.Bool("software-test")

			if startSec < 0 || duration < 0 {
				return fmt.Errorf("--start and --duration must be >= 0")
			}

			cfg, err := config.Load(configPath)
			if err != nil {
				return fmt.Errorf("load config: %w", err)
			}

			if dryRun {
				printSummary(cfg)
				return nil
			}

			if softwareTest {
				return runSoftwareTest(cfg, startSec, duration, codec)
			}

			return run(cfg, startSec, duration, codec, usePBO)
		},
	}
}

func analyzeCommand() *cli.Command {
	defOpts := timeline.DefaultBreakdownOptions()
	return &cli.Command{
		Name:      "analyze",
		Aliases:   []string{"analyse"},
		Usage:     "Analyze an audio file for breakdowns and write a YAML hint file",
		ArgsUsage: "[audio]",
		Flags: []cli.Flag{
			&cli.StringFlag{
				Name:  "audio",
				Usage: "path to input audio file (can also be passed as the first argument)",
			},
			&cli.StringFlag{
				Name:    "output",
				Aliases: []string{"o"},
				Usage:   "path to output YAML hint file (default: <audio>.hints.yaml; use '-' for stdout)",
			},
			&cli.IntFlag{
				Name:  "fps",
				Value: 20,
				Usage: "analysis frames per second",
			},
			&cli.Float64Flag{
				Name:  "min-duration",
				Value: defOpts.MinDurationSec,
				Usage: "minimum consecutive low-energy seconds to enter a breakdown",
			},
			&cli.Float64Flag{
				Name:  "recover-duration",
				Value: defOpts.RecoverSec,
				Usage: "minimum consecutive normal-energy seconds to exit a breakdown",
			},
			&cli.Float64Flag{
				Name:  "enter-ratio",
				Value: defOpts.EnterRatio,
				Usage: "fraction of baseline energy below which a breakdown begins",
			},
			&cli.Float64Flag{
				Name:  "exit-ratio",
				Value: defOpts.ExitRatio,
				Usage: "fraction of baseline energy at or above which a breakdown ends",
			},
		},
		Action: func(ctx context.Context, cmd *cli.Command) error {
			audioPath := cmd.String("audio")
			if audioPath == "" && cmd.Args().Len() > 0 {
				audioPath = cmd.Args().First()
			}
			if audioPath == "" {
				return fmt.Errorf("audio path is required (pass --audio or a positional argument)")
			}

			fps := cmd.Int("fps")
			if fps <= 0 {
				return fmt.Errorf("--fps must be > 0")
			}

			opts := timeline.BreakdownOptions{
				MinDurationSec: cmd.Float64("min-duration"),
				RecoverSec:     cmd.Float64("recover-duration"),
				EnterRatio:     cmd.Float64("enter-ratio"),
				ExitRatio:      cmd.Float64("exit-ratio"),
			}
			if opts.MinDurationSec <= 0 {
				return fmt.Errorf("--min-duration must be > 0")
			}
			if opts.RecoverSec <= 0 {
				return fmt.Errorf("--recover-duration must be > 0")
			}
			if opts.EnterRatio <= 0 || opts.EnterRatio > 1 {
				return fmt.Errorf("--enter-ratio must be in (0, 1]")
			}
			if opts.ExitRatio <= 0 || opts.ExitRatio > 1 {
				return fmt.Errorf("--exit-ratio must be in (0, 1]")
			}
			if opts.EnterRatio > opts.ExitRatio {
				return fmt.Errorf("--enter-ratio (%g) must be <= --exit-ratio (%g)", opts.EnterRatio, opts.ExitRatio)
			}

			outPath := cmd.String("output")
			if outPath == "" {
				outPath = defaultHintsPath(audioPath)
			}

			return runAnalyze(audioPath, outPath, fps, opts)
		},
	}
}

func defaultHintsPath(audioPath string) string {
	ext := filepath.Ext(audioPath)
	return strings.TrimSuffix(audioPath, ext) + ".hints.yaml"
}

func runAnalyze(audioPath, outPath string, fps int, opts timeline.BreakdownOptions) error {
	frames, err := audio.Analyze(audioPath, fps)
	if err != nil {
		return fmt.Errorf("audio analysis: %w", err)
	}
	durSec := 0.0
	if fps > 0 {
		durSec = float64(len(frames)) / float64(fps)
	}
	spans := timeline.DetectBreakdowns(frames, fps, opts)
	hints := timeline.BuildHints(audioPath, durSec, fps, opts, spans)

	if outPath == "-" {
		b, err := hints.MarshalYAMLBytes()
		if err != nil {
			return err
		}
		if _, err := os.Stdout.Write(b); err != nil {
			return fmt.Errorf("write hints to stdout: %w", err)
		}
		fmt.Fprintf(os.Stderr, "Analyzed %s (%s): found %d breakdown(s)\n", audioPath, hints.Duration, len(hints.Breakdowns))
		return nil
	}

	if err := timeline.WriteHintsFile(outPath, hints); err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "Analyzed %s (%s): found %d breakdown(s), wrote %s\n", audioPath, hints.Duration, len(hints.Breakdowns), outPath)
	return nil
}

func run(cfg *config.Config, startSec, duration float64, codec string, usePBO bool) error {
	// Stage 0: Pre-analyze audio via ffmpeg -> f32le mono PCM -> per-frame FFT/waveform.
	audioFrames, err := audio.Analyze(cfg.Mix.Audio, cfg.Mix.FPS)
	if err != nil {
		return fmt.Errorf("audio analysis: %w", err)
	}
	// Plan shader timeline across the full mix so preview slices match full renders.
	visualTracks := timeline.BuildVisualTimeline(cfg, audioFrames)

	firstFrame, totalFrames := frameRange(len(audioFrames), cfg.Mix.FPS, startSec, duration)
	audioFrames = audioFrames[firstFrame : firstFrame+totalFrames]
	frameBytes := cfg.Mix.Width * cfg.Mix.Height * 4

	// Initialize hidden OpenGL context & compile all shaders referenced by the visual timeline.
	glRenderer, err := renderer.New(cfg.Mix.Width, cfg.Mix.Height, visualTracks)
	if err != nil {
		return fmt.Errorf("init renderer: %w", err)
	}
	glRenderer.SetVignette(*cfg.Visuals.Vignette)
	defer glRenderer.Close()

	// Initialize 2D overlay compositor & pre-render cached track cards.
	ov, err := overlay.New(cfg.Mix.Width, cfg.Mix.Height, cfg.Overlay, cfg.Tracks)
	if err != nil {
		return fmt.Errorf("init overlay: %w", err)
	}

	// Start ffmpeg video encoder & audio muxer subprocess.
	enc, err := encoder.StartWithCodec(cfg.Mix.Audio, cfg.Mix.Output, cfg.Mix.Width, cfg.Mix.Height, cfg.Mix.FPS, startSec, duration, codec)
	if err != nil {
		return fmt.Errorf("start encoder: %w", err)
	}

	pool := &sync.Pool{
		New: func() any {
			b := make([]byte, frameBytes)
			return &b
		},
	}
	shaderCh := make(chan FrameJob, 4)
	encodeCh := make(chan FrameJob, 4)

	var (
		wg        sync.WaitGroup
		encodeErr error
	)

	// Stage 3: Encoder goroutine.
	wg.Add(1)
	go func() {
		defer wg.Done()
		for job := range encodeCh {
			if encodeErr == nil {
				if err := enc.WriteFrame(*job.Pixels); err != nil {
					encodeErr = fmt.Errorf("ffmpeg write at frame %d: %w", job.Index, err)
				}
			}
			pool.Put(job.Pixels)
		}
	}()

	// Stage 2: Overlay worker goroutine.
	wg.Add(1)
	go func() {
		defer wg.Done()
		defer close(encodeCh)
		for job := range shaderCh {
			ov.CompositeWithStyle(*job.Pixels, job.Track, job.Audio, job.TrackAlpha, job.WaveformStyle)
			encodeCh <- job
		}
	}()

	// Stage 1: Main-thread OpenGL shader + dissolve render loop.
	if usePBO {
		glRenderer.EnablePBO()
	}
	renderStart := time.Now()
	lastReport := renderStart
	var (
		renderErr error
		pending   *FrameJob
	)
	trackDuration := *cfg.Overlay.TrackDuration
	for i := 0; i < totalFrames; i++ {
		t := float64(firstFrame+i) / float64(cfg.Mix.FPS)
		af := audioFrames[i]
		overlayState := timeline.Resolve(cfg.Tracks, t, trackDuration)
		visualState := timeline.Resolve(visualTracks, t, 0)
		waveStyle := cfg.ResolveWaveformStyle(t, overlayState.Active)

		pixels := pool.Get().(*[]byte)
		if usePBO {
			hasFrame, err := glRenderer.RenderFramePBO(visualState, t, af, *pixels)
			if err != nil {
				pool.Put(pixels)
				renderErr = fmt.Errorf("render frame %d: %w", i, err)
				break
			}
			if hasFrame && pending != nil {
				pending.Pixels = pixels
				shaderCh <- *pending
			} else {
				pool.Put(pixels)
			}
			jobMeta := FrameJob{
				Index:         i,
				TimeSec:       t,
				Audio:         af,
				Track:         overlayState.Active,
				TrackAlpha:    overlayState.OverlayAlpha,
				WaveformStyle: waveStyle,
			}
			pending = &jobMeta
		} else {
			if err := glRenderer.RenderFrame(visualState, t, af, *pixels); err != nil {
				pool.Put(pixels)
				renderErr = fmt.Errorf("render frame %d: %w", i, err)
				break
			}

			shaderCh <- FrameJob{
				Index:         i,
				TimeSec:       t,
				Audio:         af,
				Track:         overlayState.Active,
				TrackAlpha:    overlayState.OverlayAlpha,
				WaveformStyle: waveStyle,
				Pixels:        pixels,
			}
		}

		if now := time.Now(); now.Sub(lastReport) >= 250*time.Millisecond {
			printProgress(i+1, totalFrames, cfg.Mix.FPS, now.Sub(renderStart))
			lastReport = now
		}
	}

	if usePBO && renderErr == nil && pending != nil {
		pixels := pool.Get().(*[]byte)
		hasFrame, err := glRenderer.FlushPBO(*pixels)
		if err != nil {
			pool.Put(pixels)
			renderErr = fmt.Errorf("flush PBO: %w", err)
		} else if hasFrame {
			pending.Pixels = pixels
			shaderCh <- *pending
		} else {
			pool.Put(pixels)
		}
	}
	if totalFrames > 0 && renderErr == nil {
		printProgress(totalFrames, totalFrames, cfg.Mix.FPS, time.Since(renderStart))
		fmt.Fprintln(os.Stderr)
	}

	close(shaderCh)
	wg.Wait()

	closeErr := enc.Close()
	if renderErr != nil {
		return renderErr
	}
	if encodeErr != nil {
		return encodeErr
	}
	return closeErr
}

// frameRange clamps a [start, start+duration) preview slice to the available frame count.
func frameRange(available, fps int, startSec, duration float64) (first, count int) {
	first = int(startSec * float64(fps))
	if first > available {
		first = available
	}
	count = available - first
	if duration > 0 {
		if n := int(duration * float64(fps)); n < count {
			count = n
		}
	}
	return first, count
}

// printProgress prints a single-line rendering status with fps, realtime speed, and ETA.
func printProgress(done, total, fps int, elapsed time.Duration) {
	if total <= 0 {
		return
	}
	sec := elapsed.Seconds()
	if sec < 0.001 {
		sec = 0.001
	}
	pct := 100.0 * float64(done) / float64(total)
	renderFPS := float64(done) / sec
	realtime := renderFPS / float64(fps)
	eta := time.Duration(0)
	if done < total && renderFPS > 0 {
		eta = time.Duration(float64(total-done) / renderFPS * float64(time.Second))
	}
	fmt.Fprintf(os.Stderr, "\r[mixvis] %d/%d (%.1f%%) | %.1f fps (%.2fx realtime) | ETA %s   ",
		done, total, pct, renderFPS, realtime, eta.Truncate(time.Second))
}

// runSoftwareTest renders a synthetic color ramp through the encoder only.
func runSoftwareTest(cfg *config.Config, startSec, duration float64, codec string) error {
	if duration <= 0 {
		duration = 5
	}
	audioPath := cfg.Mix.Audio
	if _, err := os.Stat(audioPath); err != nil {
		tmp, err := os.MkdirTemp("", "mixvis")
		if err != nil {
			return err
		}
		defer func() { _ = os.RemoveAll(tmp) }()
		audioPath = filepath.Join(tmp, "test.wav")
		if err := encoder.WriteTestWAV(audioPath, startSec+duration); err != nil {
			return fmt.Errorf("write test wav: %w", err)
		}
		log.Printf("audio %q not found; using generated test tone", cfg.Mix.Audio)
	}

	w, h, fps := cfg.Mix.Width, cfg.Mix.Height, cfg.Mix.FPS
	enc, err := encoder.StartWithCodec(audioPath, cfg.Mix.Output, w, h, fps, startSec, duration, codec)
	if err != nil {
		return fmt.Errorf("start encoder: %w", err)
	}
	frames := int(duration * float64(fps))
	buf := make([]byte, w*h*4)
	trackDuration := *cfg.Overlay.TrackDuration
	for i := 0; i < frames; i++ {
		t := startSec + float64(i)/float64(fps)
		state := timeline.Resolve(cfg.Tracks, t, trackDuration)
		fillRamp(buf, w, h, float64(i)/float64(fps), state.OverlayAlpha)
		if err := enc.WriteFrame(buf); err != nil {
			_ = enc.Close()
			return fmt.Errorf("write frame %d: %w", i, err)
		}
	}
	return enc.Close()
}

// fillRamp paints a horizontally scrolling color ramp with a brightness pulse from alpha.
func fillRamp(buf []byte, w, h int, t, alpha float64) {
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			u := math.Mod(float64(x)/float64(w)+t*0.2, 1)
			v := float64(y) / float64(h)
			o := (y*w + x) * 4
			buf[o+0] = byte(255 * u)
			buf[o+1] = byte(255 * v * (0.4 + 0.6*alpha))
			buf[o+2] = byte(255 * (1 - u))
			buf[o+3] = 255
		}
	}
}

func printSummary(cfg *config.Config) {
	fmt.Printf("Mix: %s -> %s (%dx%d @ %d fps)\n",
		cfg.Mix.Audio, cfg.Mix.Output, cfg.Mix.Width, cfg.Mix.Height, cfg.Mix.FPS)
	trackDur := fmt.Sprintf("%.1fs", *cfg.Overlay.TrackDuration)
	if *cfg.Overlay.TrackDuration == 0 {
		trackDur = "forever"
	}
	fmt.Printf("Overlay: style=%s position=%s track_duration=%s",
		cfg.Overlay.WaveformStyle, cfg.Overlay.Position, trackDur)
	if cfg.Overlay.WaveformChangeInterval != nil && *cfg.Overlay.WaveformChangeInterval > 0 {
		fmt.Printf(" waveform_change_interval=%.1fs", *cfg.Overlay.WaveformChangeInterval)
	}
	if len(cfg.Overlay.WaveformStyles) > 0 {
		fmt.Printf(" waveform_styles=%v", cfg.Overlay.WaveformStyles)
	}
	fmt.Println()
	changeInt := fmt.Sprintf("%.1fs", *cfg.Visuals.ChangeInterval)
	if *cfg.Visuals.ChangeInterval == 0 {
		changeInt = "track-only"
	}
	fmt.Printf("Visuals: change_interval=%s transition=%.1fs breakdown_detection=%t vignette=%.2f\n",
		changeInt, *cfg.Visuals.TransitionDuration, *cfg.Visuals.BreakdownDetection, *cfg.Visuals.Vignette)
	fmt.Printf("Tracks (%d):\n", len(cfg.Tracks))
	for i, tr := range cfg.Tracks {
		fmt.Printf("  %d. [%s / %.1fs] %s - %s (shader=%s, transition=%s %.1fs)\n",
			i+1, tr.Start, tr.StartSec, tr.Artist, tr.Title, tr.Shader, tr.Transition, tr.TransitionDuration)
	}
	if len(cfg.Timeline) > 0 {
		fmt.Printf("Timeline cues (%d):\n", len(cfg.Timeline))
		for i, ev := range cfg.Timeline {
			fmt.Printf("  %d. [%s / %.1fs] shader=%q waveform=%q transition=%s %.1fs\n",
				i+1, ev.Start, ev.StartSec, ev.Shader, ev.WaveformStyle, ev.Transition, ev.TransitionDuration)
		}
	}
}
