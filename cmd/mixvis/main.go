package main

import (
	"context"
	"fmt"
	"log"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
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
	Index              int
	TimeSec            float64
	Audio              audio.FrameData
	Track              config.Track
	TrackAlpha         float64
	WaveformStyle      string
	WaveformNextStyle  string
	TransitionMode     string
	TransitionProgress float64
	InTransition       bool
	Pixels             *[]byte // Pooled width*height*4 RGBA buffer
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
		Name:                  "mixvis",
		Usage:                 "Render audio-reactive visual videos for DJ mixes",
		Version:               version,
		EnableShellCompletion: true,
		ConfigureShellCompletionCommand: func(c *cli.Command) {
			c.Hidden = false
		},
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
			&cli.DurationFlag{
				Name:  "start",
				Usage: "preview start offset (e.g. 90s, 2m26s)",
			},
			&cli.DurationFlag{
				Name:  "duration",
				Usage: "preview duration (e.g. 15s, 1m; 0 = to the end)",
			},
			&cli.StringFlag{
				Name:  "resolution",
				Usage: "override output resolution as WxH (e.g. 320x240)",
			},
			&cli.StringFlag{
				Name:  "codec",
				Value: encoder.DefaultCodec,
				Usage: "video encoder codec (libx264, h264_videotoolbox, h264_nvenc); with --fast defaults to h264_videotoolbox on macOS",
			},
			&cli.BoolFlag{
				Name:  "fast",
				Usage: "use fast preview encoding settings (ultrafast/lower quality, 128k audio, skip faststart)",
			},
			&cli.BoolFlag{
				Name:  "pbo",
				Usage: "use double-buffered OpenGL PBO async readback",
			},
			&cli.BoolFlag{
				Name:  "preview",
				Usage: "display a live OpenGL preview window instead of encoding a video file (Esc/Q to quit, Space to pause)",
			},
			&cli.BoolFlag{
				Name:  "software-test",
				Usage: "render a synthetic color-ramp video (no GL/overlay) to verify encoding; uses a generated test WAV if the audio file is missing (default 5s)",
			},
		},
		Action: func(ctx context.Context, cmd *cli.Command) error {
			configPath := cmd.String("config")
			dryRun := cmd.Bool("dry-run")
			startSec := cmd.Duration("start").Seconds()
			duration := cmd.Duration("duration").Seconds()
			codec := cmd.String("codec")
			fast := cmd.Bool("fast")
			if fast && !cmd.IsSet("codec") {
				codec = encoder.FastCodec(runtime.GOOS)
			}
			usePBO := cmd.Bool("pbo")
			preview := cmd.Bool("preview")
			softwareTest := cmd.Bool("software-test")

			if startSec < 0 || duration < 0 {
				return fmt.Errorf("--start and --duration must be >= 0")
			}

			cfg, err := config.Load(configPath)
			if err != nil {
				return fmt.Errorf("load config: %w", err)
			}

			if res := cmd.String("resolution"); res != "" {
				w, h, err := parseResolution(res)
				if err != nil {
					return err
				}
				cfg.Mix.Width = w
				cfg.Mix.Height = h
			}

			if dryRun {
				printSummary(cfg)
				return nil
			}

			if preview {
				return runPreview(cfg, startSec, duration)
			}

			encOpts := encoder.Options{Codec: codec, Fast: fast}
			if softwareTest {
				return runSoftwareTest(cfg, startSec, duration, encOpts)
			}

			return run(cfg, startSec, duration, encOpts, usePBO)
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
	fmt.Fprintf(os.Stderr, "[mixvis] Analyzing %s...\n", audioPath)
	start := time.Now()
	frames, hit, err := audio.AnalyzeCached(audioPath, fps)
	if err != nil {
		return fmt.Errorf("audio analysis: %w", err)
	}
	if hit {
		fmt.Fprintf(os.Stderr, "[mixvis] Loaded cached audio analysis (%d frames, %s)\n", len(frames), time.Since(start).Round(time.Millisecond))
	} else {
		fmt.Fprintf(os.Stderr, "[mixvis] Audio analysis complete (%d frames, %s)\n", len(frames), time.Since(start).Round(time.Millisecond))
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

func analyzeWithStatus(audioPath string, fps int) ([]audio.FrameData, error) {
	fmt.Fprintf(os.Stderr, "[mixvis] Analyzing audio (%s @ %d fps)...\n", filepath.Base(audioPath), fps)
	start := time.Now()
	audioFrames, hit, err := audio.AnalyzeCached(audioPath, fps)
	if err != nil {
		return nil, fmt.Errorf("audio analysis: %w", err)
	}
	elapsed := time.Since(start).Round(time.Millisecond)
	if hit {
		fmt.Fprintf(os.Stderr, "[mixvis] Loaded cached audio analysis (%d frames in %s)\n", len(audioFrames), elapsed)
	} else {
		fmt.Fprintf(os.Stderr, "[mixvis] Analyzed audio (%d frames in %s)\n", len(audioFrames), elapsed)
	}
	return audioFrames, nil
}

func countUniqueShaders(tracks []config.Track) int {
	seen := make(map[string]struct{}, len(tracks))
	for _, tr := range tracks {
		if tr.Shader != "" {
			seen[tr.Shader] = struct{}{}
		}
	}
	return len(seen)
}

func run(cfg *config.Config, startSec, duration float64, encOpts encoder.Options, usePBO bool) error {
	// Stage 0: Pre-analyze audio via ffmpeg -> f32le mono PCM -> per-frame FFT/waveform.
	audioFrames, err := analyzeWithStatus(cfg.Mix.Audio, cfg.Mix.FPS)
	if err != nil {
		return err
	}
	// Plan shader timeline across the full mix so preview slices match full renders.
	visualTracks := timeline.BuildVisualTimeline(cfg, audioFrames)

	firstFrame, totalFrames := frameRange(len(audioFrames), cfg.Mix.FPS, startSec, duration)
	if totalFrames <= 0 {
		return fmt.Errorf("no frames to render in requested range")
	}
	audioFrames = audioFrames[firstFrame : firstFrame+totalFrames]
	frameBytes := cfg.Mix.Width * cfg.Mix.Height * 4

	// Initialize hidden OpenGL context & compile all shaders referenced by the visual timeline.
	fmt.Fprintf(os.Stderr, "[mixvis] Compiling %d shader(s)...\n", countUniqueShaders(visualTracks))
	shaderStart := time.Now()
	glRenderer, err := renderer.New(cfg.Mix.Width, cfg.Mix.Height, visualTracks)
	if err != nil {
		return fmt.Errorf("init renderer: %w", err)
	}
	fmt.Fprintf(os.Stderr, "[mixvis] Shaders ready (%s)\n", time.Since(shaderStart).Round(time.Millisecond))
	glRenderer.SetVignette(*cfg.Visuals.Vignette)
	defer glRenderer.Close()

	// Initialize 2D overlay compositor & pre-render cached track cards.
	fmt.Fprintf(os.Stderr, "[mixvis] Preparing overlay (%d track card(s))...\n", len(cfg.Tracks))
	ovStart := time.Now()
	ov, err := overlay.New(cfg.Mix.Width, cfg.Mix.Height, cfg.Overlay, cfg.Tracks)
	if err != nil {
		return fmt.Errorf("init overlay: %w", err)
	}
	fmt.Fprintf(os.Stderr, "[mixvis] Overlay ready (%s)\n", time.Since(ovStart).Round(time.Millisecond))

	// Start ffmpeg video encoder & audio muxer subprocess.
	enc, err := encoder.StartWithOptions(cfg.Mix.Audio, cfg.Mix.Output, cfg.Mix.Width, cfg.Mix.Height, cfg.Mix.FPS, startSec, duration, encOpts)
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
		wg           sync.WaitGroup
		encodeErr    error
		encodeFailed atomic.Bool
	)

	// Stage 3: Encoder goroutine.
	wg.Add(1)
	go func() {
		defer wg.Done()
		for job := range encodeCh {
			if encodeErr == nil {
				if err := enc.WriteFrame(*job.Pixels); err != nil {
					encodeErr = fmt.Errorf("ffmpeg write at frame %d: %w", job.Index, err)
					encodeFailed.Store(true)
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
			if job.InTransition && job.WaveformNextStyle != "" && job.WaveformNextStyle != job.WaveformStyle {
				ov.CompositeWithTransition(*job.Pixels, job.Track, job.Audio, job.TrackAlpha, overlay.WaveformTransition{
					FromStyle: job.WaveformStyle,
					ToStyle:   job.WaveformNextStyle,
					Mode:      job.TransitionMode,
					Progress:  job.TransitionProgress,
				})
			} else {
				ov.CompositeWithStyle(*job.Pixels, job.Track, job.Audio, job.TrackAlpha, job.WaveformStyle)
			}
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
	for i := 0; i < totalFrames && !encodeFailed.Load(); i++ {
		t := float64(firstFrame+i) / float64(cfg.Mix.FPS)
		af := audioFrames[i]
		overlayState := timeline.Resolve(cfg.Tracks, t, trackDuration)
		visualState := timeline.Resolve(visualTracks, t, 0)
		waveStyle := cfg.ResolveWaveformStyle(t, overlayState.Active)
		waveNextStyle := ""
		if visualState.InTransition && visualState.Next != nil {
			if visualState.Next.WaveformStyle != "" {
				waveNextStyle = visualState.Next.WaveformStyle
			} else {
				waveNextStyle = cfg.ResolveWaveformStyle(visualState.Next.StartSec, overlayState.Active)
			}
		}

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
				Index:              i,
				TimeSec:            t,
				Audio:              af,
				Track:              overlayState.Active,
				TrackAlpha:         overlayState.OverlayAlpha,
				WaveformStyle:      waveStyle,
				WaveformNextStyle:  waveNextStyle,
				TransitionMode:     visualState.TransitionMode,
				TransitionProgress: visualState.TransitionProgress,
				InTransition:       visualState.InTransition,
			}
			pending = &jobMeta
		} else {
			if err := glRenderer.RenderFrame(visualState, t, af, *pixels); err != nil {
				pool.Put(pixels)
				renderErr = fmt.Errorf("render frame %d: %w", i, err)
				break
			}

			shaderCh <- FrameJob{
				Index:              i,
				TimeSec:            t,
				Audio:              af,
				Track:              overlayState.Active,
				TrackAlpha:         overlayState.OverlayAlpha,
				WaveformStyle:      waveStyle,
				WaveformNextStyle:  waveNextStyle,
				TransitionMode:     visualState.TransitionMode,
				TransitionProgress: visualState.TransitionProgress,
				InTransition:       visualState.InTransition,
				Pixels:             pixels,
			}
		}

		if now := time.Now(); now.Sub(lastReport) >= 250*time.Millisecond {
			printProgress(i+1, totalFrames, cfg.Mix.FPS, now.Sub(renderStart))
			lastReport = now
		}
	}

	if usePBO && renderErr == nil && !encodeFailed.Load() && pending != nil {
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

// parseResolution parses a "WxH" resolution string (e.g. "320x240" or "1920X1080").
// transitionSeekLead is how many seconds before a transition begins the J/K preview keys land.
const transitionSeekLead = 2.0

// adjacentTransitionLead returns the time transitionSeekLead seconds before the next (forward) or
// previous transition begins, relative to t. A transition begins at StartSec - TransitionDuration;
// the first entry has no transition. For backward seeks with no earlier transition it returns 0.
func adjacentTransitionLead(tracks []config.Track, t float64, forward bool) (float64, bool) {
	const eps = 0.5
	best, found := 0.0, false
	for i := 1; i < len(tracks); i++ {
		begin := tracks[i].StartSec - tracks[i].TransitionDuration
		target := math.Max(begin-transitionSeekLead, 0)
		if forward {
			if target > t+eps && (!found || target < best) {
				best, found = target, true
			}
		} else if target < t-eps && (!found || target > best) {
			best, found = target, true
		}
	}
	if !forward && !found {
		return 0, true
	}
	return best, found
}

func parseResolution(s string) (width, height int, err error) {
	parts := strings.Split(strings.ToLower(strings.TrimSpace(s)), "x")
	if len(parts) != 2 {
		return 0, 0, fmt.Errorf("invalid --resolution %q: expected WxH (e.g. 320x240)", s)
	}
	w, err := strconv.Atoi(strings.TrimSpace(parts[0]))
	if err != nil {
		return 0, 0, fmt.Errorf("invalid --resolution %q width: %w", s, err)
	}
	h, err := strconv.Atoi(strings.TrimSpace(parts[1]))
	if err != nil {
		return 0, 0, fmt.Errorf("invalid --resolution %q height: %w", s, err)
	}
	if w <= 0 || h <= 0 {
		return 0, 0, fmt.Errorf("invalid --resolution %q: width and height must be > 0", s)
	}
	return w, h, nil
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

func runPreview(cfg *config.Config, startSec, duration float64) error {
	audioFrames, err := analyzeWithStatus(cfg.Mix.Audio, cfg.Mix.FPS)
	if err != nil {
		return err
	}
	fmt.Fprintf(os.Stderr, "[mixvis] Building visual timeline...\n")
	tlStart := time.Now()
	visualTracks := timeline.BuildVisualTimeline(cfg, audioFrames)
	fmt.Fprintf(os.Stderr, "[mixvis] Timeline ready (%d segment(s) in %s)\n", len(visualTracks), time.Since(tlStart).Round(time.Millisecond))

	firstFrame, totalFrames := frameRange(len(audioFrames), cfg.Mix.FPS, startSec, duration)
	if totalFrames <= 0 {
		return fmt.Errorf("no frames to preview in requested range")
	}
	audioFrames = audioFrames[firstFrame : firstFrame+totalFrames]
	frameBytes := cfg.Mix.Width * cfg.Mix.Height * 4

	fmt.Fprintf(os.Stderr, "[mixvis] Compiling %d shader(s)...\n", countUniqueShaders(visualTracks))
	shaderStart := time.Now()
	glRenderer, err := renderer.NewWithOptions(cfg.Mix.Width, cfg.Mix.Height, renderer.Options{Visible: true}, visualTracks)
	if err != nil {
		return fmt.Errorf("init preview renderer: %w", err)
	}
	fmt.Fprintf(os.Stderr, "[mixvis] Shaders ready (%s)\n", time.Since(shaderStart).Round(time.Millisecond))
	glRenderer.SetVignette(*cfg.Visuals.Vignette)
	defer glRenderer.Close()

	fmt.Fprintf(os.Stderr, "[mixvis] Preparing overlay (%d track card(s))...\n", len(cfg.Tracks))
	ovStart := time.Now()
	ov, err := overlay.New(cfg.Mix.Width, cfg.Mix.Height, cfg.Overlay, cfg.Tracks)
	if err != nil {
		return fmt.Errorf("init overlay: %w", err)
	}
	fmt.Fprintf(os.Stderr, "[mixvis] Overlay ready (%s)\n", time.Since(ovStart).Round(time.Millisecond))

	pixels := make([]byte, frameBytes)
	trackDuration := *cfg.Overlay.TrackDuration
	fps := float64(cfg.Mix.FPS)

	fmt.Fprintf(os.Stderr, "[mixvis] Preview window open (%dx%d @ %d fps) — Space: pause/resume, Left/Right: -/+10s, J/K: next/previous transition (-2s), Esc/Q: quit\n",
		cfg.Mix.Width, cfg.Mix.Height, cfg.Mix.FPS)

	audioCmd := startPreviewAudio(cfg.Mix.Audio, startSec, duration)
	defer func() { stopPreviewAudio(audioCmd) }()

	paused := false
	spaceWasDown := false
	leftWasDown := false
	rightWasDown := false
	jWasDown := false
	kWasDown := false
	lastTitle := time.Time{}
	endSec := float64(firstFrame+totalFrames) / fps
	lastT := float64(firstFrame) / fps
	lastShader := ""
	playStart := time.Now()
	pauseStart := time.Time{}
	idx := 0

	var seekBy func(deltaSec float64)
	seekTo := func(absSec float64) {
		seekBy(absSec - float64(firstFrame+idx)/fps)
	}
	seekBy = func(deltaSec float64) {
		newIdx := idx + int(math.Round(deltaSec*fps))
		if newIdx < 0 {
			newIdx = 0
		}
		if newIdx >= totalFrames {
			newIdx = totalFrames - 1
		}
		idx = newIdx
		newAbsSec := float64(firstFrame+newIdx) / fps
		lastT = newAbsSec
		now := time.Now()
		playStart = now.Add(-time.Duration(float64(newIdx) / fps * float64(time.Second)))
		if paused {
			pauseStart = now
		}

		stopPreviewAudio(audioCmd)
		audioCmd = nil
		if !paused {
			remDur := 0.0
			if duration > 0 {
				remDur = float64(totalFrames-newIdx) / fps
			}
			audioCmd = startPreviewAudio(cfg.Mix.Audio, newAbsSec, remDur)
		}

		vs := timeline.Resolve(visualTracks, newAbsSec, 0)
		lastShader = filepath.Base(vs.Active.Shader)
		ts := formatPreviewTime(newAbsSec)
		glRenderer.SetWindowTitle(fmt.Sprintf("mixvis preview — %s | %s", ts, lastShader))
		state := ""
		if paused {
			state = " [PAUSED]"
		}
		fmt.Fprintf(os.Stderr, "\r[mixvis] Preview %s / %s%s | %s   ",
			ts, formatPreviewTime(endSec), state, lastShader)
		lastTitle = now
	}

	for !glRenderer.ShouldClose() && idx < totalFrames {
		spaceDown := glRenderer.SpacePressed()
		if spaceDown && !spaceWasDown {
			paused = !paused
			if paused {
				pauseStart = time.Now()
				signalPreviewAudio(audioCmd, syscall.SIGSTOP)
				fmt.Fprintf(os.Stderr, "\r[mixvis] Preview %s / %s [PAUSED] | %s   ",
					formatPreviewTime(lastT), formatPreviewTime(endSec), lastShader)
			} else {
				playStart = playStart.Add(time.Since(pauseStart))
				if audioCmd == nil {
					remDur := 0.0
					if duration > 0 {
						remDur = float64(totalFrames-idx) / fps
					}
					audioCmd = startPreviewAudio(cfg.Mix.Audio, float64(firstFrame+idx)/fps, remDur)
				} else {
					signalPreviewAudio(audioCmd, syscall.SIGCONT)
				}
			}
		}
		spaceWasDown = spaceDown

		leftDown := glRenderer.LeftPressed()
		if leftDown && !leftWasDown {
			seekBy(-10)
		}
		leftWasDown = leftDown

		rightDown := glRenderer.RightPressed()
		if rightDown && !rightWasDown {
			seekBy(10)
		}
		rightWasDown = rightDown

		jDown := glRenderer.JPressed()
		if jDown && !jWasDown {
			if target, ok := adjacentTransitionLead(visualTracks, float64(firstFrame+idx)/fps, true); ok {
				seekTo(target)
			}
		}
		jWasDown = jDown

		kDown := glRenderer.KPressed()
		if kDown && !kWasDown {
			if target, ok := adjacentTransitionLead(visualTracks, float64(firstFrame+idx)/fps, false); ok {
				seekTo(target)
			}
		}
		kWasDown = kDown

		if paused {
			glRenderer.PollEvents()
			time.Sleep(16 * time.Millisecond)
			continue
		}

		targetIdx := int(time.Since(playStart).Seconds() * fps)
		if targetIdx < idx {
			time.Sleep(2 * time.Millisecond)
			glRenderer.PollEvents()
			continue
		}
		if targetIdx >= totalFrames {
			break
		}
		idx = targetIdx

		t := float64(firstFrame+idx) / fps
		af := audioFrames[idx]
		overlayState := timeline.Resolve(cfg.Tracks, t, trackDuration)
		visualState := timeline.Resolve(visualTracks, t, 0)
		waveStyle := cfg.ResolveWaveformStyle(t, overlayState.Active)
		waveNextStyle := ""
		if visualState.InTransition && visualState.Next != nil {
			if visualState.Next.WaveformStyle != "" {
				waveNextStyle = visualState.Next.WaveformStyle
			} else {
				waveNextStyle = cfg.ResolveWaveformStyle(visualState.Next.StartSec, overlayState.Active)
			}
		}

		if err := glRenderer.RenderFrame(visualState, t, af, pixels); err != nil {
			return fmt.Errorf("render preview frame %d: %w", idx, err)
		}
		if visualState.InTransition && waveNextStyle != "" && waveNextStyle != waveStyle {
			ov.CompositeWithTransition(pixels, overlayState.Active, af, overlayState.OverlayAlpha, overlay.WaveformTransition{
				FromStyle: waveStyle,
				ToStyle:   waveNextStyle,
				Mode:      visualState.TransitionMode,
				Progress:  visualState.TransitionProgress,
			})
		} else {
			ov.CompositeWithStyle(pixels, overlayState.Active, af, overlayState.OverlayAlpha, waveStyle)
		}
		if err := glRenderer.PresentRGBA(pixels); err != nil {
			return fmt.Errorf("present preview frame %d: %w", idx, err)
		}

		lastT = t
		lastShader = filepath.Base(visualState.Active.Shader)
		if now := time.Now(); now.Sub(lastTitle) >= 250*time.Millisecond {
			ts := formatPreviewTime(t)
			glRenderer.SetWindowTitle(fmt.Sprintf("mixvis preview — %s | %s", ts, lastShader))
			fmt.Fprintf(os.Stderr, "\r[mixvis] Preview %s / %s | %s   ",
				ts, formatPreviewTime(endSec), lastShader)
			lastTitle = now
		}

		idx++
	}
	fmt.Fprintln(os.Stderr)
	return nil
}

func formatPreviewTime(sec float64) string {
	if sec < 0 {
		sec = 0
	}
	hours := int(sec) / 3600
	mins := (int(sec) % 3600) / 60
	rem := sec - float64(hours*3600+mins*60)
	if hours > 0 {
		return fmt.Sprintf("%d:%02d:%04.1f", hours, mins, rem)
	}
	return fmt.Sprintf("%02d:%04.1f", mins, rem)
}

func startPreviewAudio(audioPath string, startSec, duration float64) *exec.Cmd {
	ffplayPath, err := exec.LookPath("ffplay")
	if err != nil {
		fmt.Fprintf(os.Stderr, "[mixvis] ffplay not found; preview will run silently\n")
		return nil
	}
	args := []string{"-nodisp", "-autoexit", "-loglevel", "quiet"}
	if startSec > 0 {
		args = append(args, "-ss", fmt.Sprintf("%.3f", startSec))
	}
	if duration > 0 {
		args = append(args, "-t", fmt.Sprintf("%.3f", duration))
	}
	args = append(args, audioPath)
	cmd := exec.Command(ffplayPath, args...)
	if err := cmd.Start(); err != nil {
		fmt.Fprintf(os.Stderr, "[mixvis] could not start ffplay (%v); preview will run silently\n", err)
		return nil
	}
	return cmd
}

func signalPreviewAudio(cmd *exec.Cmd, sig syscall.Signal) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = cmd.Process.Signal(sig)
}

func stopPreviewAudio(cmd *exec.Cmd) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	_ = cmd.Process.Signal(syscall.SIGCONT)
	_ = cmd.Process.Kill()
	_ = cmd.Wait()
}

// runSoftwareTest renders a synthetic color ramp through the encoder only.
func runSoftwareTest(cfg *config.Config, startSec, duration float64, encOpts encoder.Options) error {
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
	enc, err := encoder.StartWithOptions(audioPath, cfg.Mix.Output, w, h, fps, startSec, duration, encOpts)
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
