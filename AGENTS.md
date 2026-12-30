# AGENTS.md

Guidance for coding agents working in the `mixvis` repository.

## Project Overview

`mixvis` is a YAML-driven Go CLI that renders audio-reactive visual videos (`.mp4`) for DJ mixes using embedded GLSL fragment shaders, smooth/noise/radial/wipe transitions, an explicit `timeline[]` of shader cues (or automatic mid-track/breakdown shader rotation), breathing vignette, and 2D album-art/track-info/waveform overlays. See [shaders/README.md](shaders/README.md) for the shader catalog and parameter docs.

## Tech Stack

- **Language:** Go `1.27.1` (`module mixvis`, CGo enabled for OpenGL/GLFW)
- **Dependencies:**
  - `gopkg.in/yaml.v3` — declarative `mix.yaml` parsing
  - `github.com/go-gl/gl` (`v3.3-core/gl`) — OpenGL 3.3 Core bindings
  - `github.com/go-gl/glfw/v3.3/glfw` — hidden window / OpenGL context management
- **Shaders:** GLSL `#version 330 core` fragment shaders (`shaders/*.frag`)
- **External CLI Tools:**
  - `ffmpeg` (8.1 detected) — used for both audio decoding (mono 44.1 kHz `f32le` PCM) and H.264/AAC `.mp4` encoding/muxing (avoids `libav*` CGo complexity)
  - `golangci-lint` (2.13.2 detected) — linting via `make lint`
- **Platform:** Developed on macOS (`darwin/arm64`). macOS requires Xcode Command Line Tools and `glfw.OpenGLForwardCompatible = True` for OpenGL 3.3 Core. Linux requires `libgl1-mesa-dev` / `xorg-dev` (and `xvfb-run` on headless servers).

## Directory Structure

```text
.
├── Makefile                      # build, lint, test, clean, help targets
├── go.mod / go.sum               # Go module definition
├── retro-breaks/
│   └── mix.yaml                  # Example multi-track mix driven by an explicit `timeline[]` of shader/waveform/transition cues
├── cmd/
│   └── mixvis/
│       ├── main.go               # CLI flags, config load, 3-stage pipeline, `analyze` subcommand, preview window & software test mode
│       └── main_test.go          # Tests for frameRange preview slicing
├── internal/
│   ├── config/
│   │   ├── config.go             # YAML schema, defaults, validation, ParseTimestamp
│   │   └── config_test.go        # Unit tests for defaults, validation errors, timestamps
│   ├── timeline/
│   │   ├── timeline.go           # Track selection, transition window & overlay alpha envelope
│   │   ├── hints.go              # `analyze` breakdown hint file (YAML) read/write
│   │   ├── timeline_test.go      # Unit tests for transitions, clamping, overlay fade
│   │   ├── visuals.go            # PlanVisuals: periodic rotation & breakdown detection
│   │   └── visuals_test.go       # Unit tests for breakdown/periodic visual planning
│   ├── audio/
│   │   ├── analyzer.go           # ffmpeg PCM pipe -> per-frame bands, RMS, beat & waveform
│   │   ├── cache.go              # On-disk analysis cache (key: file stat, fps, analyzer constants)
│   │   ├── fft.go                # Hann window & in-place radix-2 Cooley-Tukey FFT
│   │   └── analyzer_test.go      # Synthetic sine/click/silence tests + ffmpeg integration test
│   ├── renderer/
│   │   ├── gl.go                 # Hidden GLFW context, FBO A/B/Out/Prev, PBO readback, vignette
│   │   ├── shaders.go            # Fullscreen vert shader, Uniforms, evolving params, GLSL loader
│   │   ├── shaders_test.go       # Embedded/disk shader loading tests (all built-in shaders)
│   │   └── gl_test.go            # Main-thread GL tests for Y-flip, transitions, compile errors
│   ├── overlay/
│   │   ├── overlay.go            # Compositor blending cached track cards & live waveform
│   │   ├── card.go               # Track card rendering
│   │   ├── transition.go         # Waveform-style transition blending
│   │   ├── overlay_test.go       # Unit tests for overlay layout & compositing
│   │   └── waveform.go           # Waveform renderers (mirrored_bars, line, bars, circular, spectrum)
│   └── encoder/
│       ├── ffmpeg.go             # Raw top-left RGBA stdin pipe -> libx264/AAC mp4 muxer
│       └── testwav.go            # Synthetic mono 16-bit 44.1 kHz test WAV generator
└── shaders/
    ├── embed.go                  # //go:embed *.frag — embeds all built-in shaders into the binary
    ├── README.md                 # Shader catalog, uniform contract, and uParam1..3 documentation
    ├── dissolve.frag             # FBO A/B transition blend, Y-flip, and breathing vignette
    └── *.frag                    # 57 built-in shaders (32 energetic, 19 calm, 6 explicit-only; some use uPrevFrame)
```

### Package Dependency Direction
Keep imports strictly acyclic:
- `cmd/mixvis` -> all `internal/*` packages
- `internal/config` -> no internal deps
- `internal/audio` -> no internal deps
- `internal/encoder` -> no internal deps
- `internal/timeline` -> `internal/config`
- `internal/overlay` -> `internal/config`, `internal/audio`
- `internal/renderer` -> `internal/config`, `internal/timeline`, `internal/audio`

### Workspace Media Artifacts
Files like `beats.flac`, `beats.cue`, `beats_preview.mp4`, `my_mix_visuals.mp4`, `phase3_review.mp4`, and `bin/mixvis` are local media/build artifacts in the root directory. Do not assume they should be modified or deleted.

## Architecture & Key Contracts

### 3-Stage Rendering Pipeline (`cmd/mixvis/main.go`)
- **Stage 0 (Startup):** `audio.Analyze` decodes the full audio track into `[]audio.FrameData` (one entry per video frame) with bounded streaming memory. `timeline.PlanVisuals` plans mid-track shader rotations and breakdown switches over the full mix before any `-start`/`-duration` preview slice is taken.
- **Stage 1 (Main OS Thread):** `runtime.LockOSThread()` is called in `init()`. Loops sequentially over deterministic timestamps `t = float64(firstFrame+i) / float64(cfg.Mix.FPS)`:
  - Resolves `overlayState` from `cfg.Tracks` (drives track card & `OverlayAlpha`) and `visualState` from `visualTracks` (drives shaders & transitions so mid-track visual changes don't reset the track card).
  - Renders active shader to `fboA` (and incoming shader to `fboB` **only** when `visualState.InTransition`). Shaders declaring `uPrevFrame` sample `fboPrev` (texture unit `2`), and the un-flipped result is blitted back to `fboPrev` via `gl.BlitFramebuffer`.
  - Composites via `shaders/dissolve.frag` into `fboOut` with the single GPU Y-flip (`vUV.y = 1.0 - vUV.y`) and breathing vignette (`uVignette`) so `gl.ReadPixels` returns top-left RGBA bytes.
  - Sends pooled `*[]byte` RGBA buffers via `shaderCh` (buffered: 4).
- **Stage 2 (Overlay Worker Goroutine):** Calls `ov.Composite(...)` in-place and forwards jobs on `encodeCh` (buffered: 4).
- **Stage 3 (Encoder Goroutine):** Writes raw RGBA bytes to `ffmpeg` stdin and returns buffers to `sync.Pool`.

### YAML Schema (`internal/config/config.go`)
- `mix`: `audio` (required), `output` (required), `width` (default `1920`), `height` (default `1080`), `fps` (default `60`).
- `overlay`: `waveform_style` (`mirrored_bars` | `line` | `bars` | `circular` | `spectrum` | `none`, default `mirrored_bars`), `waveform_styles` (optional pool rotated every `waveform_change_interval` seconds, default `120` when the pool has >1 entry), `position` (`bottom` | `top`, default `bottom`), optional `font_path`, `track_duration` (`*float64`, default `6.0`s hold; `0` = stay visible until next track, fading out on transition).
- `visuals`:
  - `change_interval` (`*float64`, default `60.0`s; `0` = change shaders only on new track)
  - `transition_duration` (`*float64`, default `6.0`s cross-fade for automatic shader changes)
  - `breakdown_detection` (`*bool`, default `true`; switches to calmer shaders during sustained low-energy dips)
  - `vignette` (`*float64`, default `0.35`, range `0..1`; `0` disables; breathes `±25%` over time)
  - `calm_shaders` / `energetic_shaders`: optional override lists (defaults to the 19 calm and 32 energetic embedded shaders)
  - `params` / `image`: optional global defaults for `uParam1..3` (`{min, max, audio_reactive, audio_source}` each, values `0..1`) and `uImage`
- `tracks[]` (at least 1, ordered by `start`): `start` (`SS`, `MM:SS`, or `HH:MM:SS` with optional fractional seconds), `artist`, `title`, `art`, `shader` (disk path or embedded shader name like `neon_grid.frag`; disk files take precedence, fallback matches `filepath.Base` against `shaders.FS`), `image` (optional PNG/JPEG/GIF path bound to `uImage`), `transition` (`dissolve` | `noise_dissolve` | `radial` | `wipe` | `wipe_vertical` | `wipe_diagonal` | `zoom_blur` | `pixelate` | `swirl` | `blinds`, default `dissolve`), `transition_duration` (`>= 0`, seconds leading **up to** `start`), plus optional `waveform_style` and `params` overrides. Every track needs a `shader` unless a `timeline[]` cue sets one.
- `timeline[]` (optional, ordered by `start`): explicit cues with `start`, `shader`, `image`, `waveform_style`, `transition`, `transition_duration` (seconds **starting at** `start`; the new shader is fully in at `start + transition_duration`) and `params`. When any cue sets a shader, it replaces automatic rotation and breakdown switching. `start + transition_duration` must be strictly increasing across shader cues.

### GLSL Shader Contract (`#version 330 core`)
Every track fragment shader receives:
- `in vec2 vUV;` (normalized `0..1`, bottom-left origin)
- `uniform vec2 uResolution;`
- `uniform float uTime;` (seconds)
- `uniform float uBass;`, `uMid;`, `uHigh;`, `uBeat;` (normalized `0..1`)
- `uniform float uParam1;`, `uParam2;`, `uParam3;` (normalized `0..1`, smoothly evolving per-segment)
- `uniform sampler2D uPrevFrame;` (optional, texture unit `2`, previous un-flipped rendered frame for feedback/trail shaders)

`shaders/dissolve.frag` receives:
- `uniform sampler2D uTexA;`, `uTexB;`
- `uniform float uProgress;` (`0..1`)
- `uniform int uMode;` (`0` dissolve, `1` noise_dissolve, `2` radial, `3` wipe, `4` wipe_vertical, `5` wipe_diagonal, `6` zoom_blur, `7` pixelate, `8` swirl, `9` blinds)
- `uniform float uVignette;` (`0..1`, edge-softening vignette applied after blending)

## Build, Lint, Test & Run Commands

### Makefile Targets
```sh
make all      # build, lint, and test (default)
make build    # go build -ldflags "-s -w -X main.version=..." -o bin/mixvis ./cmd/mixvis
make lint     # golangci-lint run ./...
make test     # go test ./...
make clean    # rm -rf bin/ dist/
make help     # print target descriptions
```

### Direct Go Commands
```sh
go build ./...
go test ./...
go test ./internal/config ./internal/timeline ./internal/audio ./cmd/mixvis
go test -run TestAnalyzeBands ./internal/audio
```

### CLI Flags (`bin/mixvis`)
```sh
./bin/mixvis -dry-run -config mix.yaml                    # Validate config & print timeline summary
./bin/mixvis -software-test -config mix.yaml              # Render synthetic color ramp (generates temp WAV if audio missing; default 5s)
./bin/mixvis -config mix.yaml -start 10s -duration 15s    # Preview slice [start, start+duration)
./bin/mixvis -config mix.yaml --preview                   # Live preview window (Space pause, Left/Right ±10s, J/K next/previous transition −2s)
./bin/mixvis analyze beats.flac                           # Detect breakdowns and write a YAML hint file
```

Other flags: `--resolution WxH`, `--codec` (`libx264` | `h264_videotoolbox` | `h264_nvenc`), `--fast` (quick preview encode), `--pbo` (async readback). Audio analysis results are cached under `os.UserCacheDir()/mixvis/analysis`; bump `cacheVersion` in `internal/audio/cache.go` when changing the cache format.

There is no `-output` flag; output always goes to `mix.output` in the YAML config. To render a review/preview clip without modifying `mix.yaml` or overwriting `my_mix_visuals.mp4`, pass a temporary YAML config (with absolute paths for `audio` and `shader`) via `-config`. For multi-track review clips, pick `-start` around a track transition (e.g., `-start 257s -duration 30s` for the `04:32` transition) so both shaders and the transition window appear.

### Test Environment Notes
- `internal/renderer/gl_test.go` and full `bin/mixvis` renders (everything except `-dry-run` and `-software-test`, including `-duration` previews) open a hidden GLFW/OpenGL 3.3 Core window on the OS main thread. They **require access to a window server / GPU pixel format**:
  - **macOS sandboxes:** Restricted sandboxes block window-server IPC and fail with `Connection Invalid error for service com.apple.hiservices-xpcservice` followed by `panic: FormatUnavailable: NSGL: Failed to find a suitable pixel format`. In agent environments, run full `bin/mixvis` renders and `go test ./internal/renderer` **outside the sandbox** (`BypassSandbox: true`) rather than wasting an audio-analysis pass failing inside it.
  - **Headless Linux:** Run under `xvfb-run`.
- `go build ./...` inside a restricted sandbox can fail with `error obtaining VCS status: exit status 128`; pass `-buildvcs=false` when building inside the sandbox.
- `TestLoadFragmentSource` in `internal/renderer/shaders_test.go` runs without a GPU/window server; `internal/renderer/gl_test.go` requires one.
- `TestAnalyzeFFmpeg` in `internal/audio/analyzer_test.go` automatically skips if `ffmpeg` is not on `PATH`.
- `internal/encoder` currently has no unit test file.

## Coding Conventions

- **Thread safety & OpenGL:** Never invoke `gl.*` or `glfw.*` outside the main OS thread. Keep `runtime.LockOSThread()` in `cmd/mixvis/main.go`'s `init()` and in `renderer` tests via `TestMain`.
- **Error handling:** Wrap errors with context using `fmt.Errorf("...: %w", err)` and include relevant identifiers (e.g., track index/title, config path, shader file name/label). Prefer returning errors over panicking (exception: `fft` panics on invalid non-power-of-two lengths).
- **Resource cleanup:** Check error returns when closing pipes/subprocesses; drain `stdout` before `cmd.Wait()` on early error so `ffmpeg` does not block on a broken pipe. Make `Close()` idempotent (as in `Renderer.Close`).
- **Memory & allocations:** Reuse buffers in hot loops (`sync.Pool` for RGBA frames in `main.go`, caller-provided scratch slices in `fftMagnitudes`, sliding sample buffer in `audio.analyzeReader`). Always set `gl.PixelStorei(gl.PACK_ALIGNMENT, 1)` before `gl.ReadPixels`.
- **Coordinate system:** Top-left origin RGBA byte order is the contract between `renderer.RenderFrame` output, `overlay.Composite`, and `encoder.WriteFrame`. Keep Y-flipping in `shaders/dissolve.frag` rather than on the CPU.
- **Formatting & docs:** Standard `gofmt` style; concise doc comments on exported types, functions, and constants explaining units, ranges, and coordinate conventions.
- **Testing:** Use standard library `testing` with table-driven subtests/cases (`cases := []struct{...}`). Use `t.Helper()` and `t.TempDir()` for temp YAML/shader/WAV files. Keep unit tests self-contained without relying on root media files (`beats.flac`, etc.).
- **Transition convention:** A track's `transition_duration` always runs leading **up to** that track's `StartSec` while the previous track remains `Active`; overlapping windows clamp to the active track's start.
- **Demo & preview convention:** All `demo/*.yaml` configs and shader preview images (`shaders/previews/*.jpg`) must be rendered with `overlay.waveform_style: "none"`.
