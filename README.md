# mixvis

A YAML-driven Go CLI that renders synced audio-reactive visual videos (`.mp4`) for DJ mixes using OpenGL 3.3 Core fragment shaders, 10 GPU transitions, cached album-art track cards, and live waveform overlays.

## Prerequisites

- **Go** `1.22+` (CGo enabled for OpenGL/GLFW)
- **FFmpeg** on `PATH` (used for audio decoding and H.264/AAC encoding/muxing)
- **OpenGL / window system:**
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`)
  - **Linux:** `libgl1-mesa-dev` and `xorg-dev` (use `xvfb-run` on headless machines)

## Build & Test

```sh
make build   # outputs bin/mixvis
make lint    # runs golangci-lint
make test    # runs go test ./...
```

## Quick Start

```sh
# Validate mix.yaml and print the resolved timeline
./bin/mixvis -dry-run -config mix.yaml

# Render a full mix
./bin/mixvis -config mix.yaml

# Render a 30-second preview starting at 04:17 (257s)
./bin/mixvis -config mix.yaml -start 257 -duration 30

# Use hardware encoding on macOS (Apple Silicon / Intel) + PBO async readback
./bin/mixvis -config mix.yaml -codec h264_videotoolbox -pbo

# Software-only encoder smoke test (no OpenGL context required)
./bin/mixvis -software-test -config mix.yaml
```

### CLI Flags

| Flag | Default | Description |
| --- | --- | --- |
| `-config` | `mix.yaml` | Path to declarative mix YAML file |
| `-dry-run` | `false` | Validate config and print timeline summary |
| `-start` | `0` | Preview start offset in seconds |
| `-duration` | `0` | Preview duration in seconds (`0` = full mix) |
| `-codec` | `libx264` | Video codec: `libx264`, `h264_videotoolbox`, or `h264_nvenc` |
| `-pbo` | `false` | Enable double-buffered OpenGL PBO async readback |
| `-software-test` | `false` | Render synthetic color ramp to verify FFmpeg encoding |

## Configuration (`mix.yaml`)

```yaml
mix:
  audio: "./beats.flac"
  output: "./my_mix_visuals.mp4"
  width: 1920   # default: 1920
  height: 1080  # default: 1080
  fps: 60       # default: 60

overlay:
  waveform_style: "mirrored_bars" # mirrored_bars | line
  position: "bottom"              # bottom | top
  # font_path: "./fonts/Inter.ttf" # optional TTF/OTF override

tracks:
  - start: "00:00"
    artist: "Artist One"
    title: "Opening Track"
    art: "./covers/track1.jpg"
    shader: "neon_grid.frag"
    # image: "./logo.png"           # optional image texture bound to uImage
    transition: "dissolve"          # dissolve | noise_dissolve | radial | wipe | wipe_vertical | wipe_diagonal | zoom_blur | pixelate | swirl | blinds
    transition_duration: 6.0        # seconds leading UP TO start
```

Timestamps accept `SS`, `MM:SS`, or `HH:MM:SS` (with optional fractional seconds). If a track's cover image is missing or empty, a stylized gradient vinyl-disc placeholder is rendered automatically.

## Included Shaders & Transitions

`mixvis` ships with lots of built-in audio-reactive GLSL shaders (energetic and calm pools, with `320x200` preview images and `uParam1`–`uParam3` docs) — see the full catalog in [shaders/README.md](shaders/README.md).

### Transitions (`shaders/dissolve.frag`)

All transitions are GPU-composited with a single Y-flip and optional breathing vignette:

`dissolve` · `noise_dissolve` · `radial` · `wipe` · `wipe_vertical` · `wipe_diagonal` · `zoom_blur` · `pixelate` · `swirl` · `blinds`

See [shaders/README.md](shaders/README.md#transitions-dissolvefrag) for descriptions of each mode.

### Custom Shader Contract (`#version 330 core`)

Any fragment shader placed in `shaders/` (or referenced by disk path) works without Go code changes:

```glsl
in vec2 vUV;                // normalized 0..1
uniform vec2 uResolution;
uniform float uTime;        // seconds
uniform float uBass;        // 0..1 (20-250 Hz)
uniform float uMid;         // 0..1 (250-2000 Hz)
uniform float uHigh;        // 0..1 (2000-16000 Hz)
uniform float uBeat;        // 0..1 decaying onset impulse
uniform float uParam1;      // 0..1 evolving parameter
uniform float uParam2;      // 0..1 evolving parameter
uniform float uParam3;      // 0..1 evolving parameter
uniform sampler2D uPrevFrame; // optional previous frame (texture unit 2)
uniform sampler2D uImage;     // optional YAML image: texture (texture unit 3)
uniform float uHasImage;      // 1.0 when uImage is bound, else 0.0
```

## Headless Linux / Docker

On servers without an attached display, run under `xvfb-run` so GLFW can acquire an OpenGL 3.3 Core context:

```sh
sudo apt-get install -y ffmpeg libgl1-mesa-dev xorg-dev xvfb
xvfb-run -a -s "-screen 0 1920x1080x24" ./bin/mixvis -config mix.yaml
```
