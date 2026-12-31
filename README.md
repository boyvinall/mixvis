# mixvis

A YAML-driven Go CLI that renders synced audio-reactive visual videos (`.mp4`) for DJ mixes using OpenGL 3.3 Core fragment shaders, 10 GPU transitions, cached album-art track cards, and live waveform overlays.

## Example

[`retro-breaks/mix.yaml`](retro-breaks/mix.yaml) is a complete multi-track example driven by an explicit `timeline[]` of shader, waveform and transition cues. The resulting video is published at <https://youtu.be/UFgX533wJo4>.

![](https://github.com/user-attachments/assets/67dfb1a3-8c7e-49ad-bbc3-b6cf73dbd009)

## Prerequisites

- **Go** `1.27.1+` (CGo enabled for OpenGL/GLFW)
- **ffmpeg** on `PATH` (used for audio decoding and H.264/AAC encoding/muxing)
- **ffplay** (optional, ships with FFmpeg) for audio in `--preview`; without it the preview is silent
- **OpenGL / window system:**
  - **macOS:** Xcode Command Line Tools (`xcode-select --install`)
  - **Linux:** `libgl1-mesa-dev` and `xorg-dev` (use `xvfb-run` on headless machines)

> [!NOTE]
> mixvis has only been tested on macOS so far. The Linux requirements above and the headless/Docker instructions below are untested.

## Build & Test

```sh
make build   # outputs bin/mixvis
make lint    # runs golangci-lint
make test    # runs go test ./...
```

## Quick Start

```sh
# Validate mix.yaml and print the resolved timeline
./bin/mixvis --dry-run --config mix.yaml

# Render a full mix
./bin/mixvis --config mix.yaml

# Render a 30-second preview starting at 04:17
./bin/mixvis --config mix.yaml --start 4m17s --duration 30s

# Open a live preview window instead of encoding (see Preview Controls below)
./bin/mixvis --config mix.yaml --preview

# Render a quick, lower-quality 30-second clip for review
./bin/mixvis --config mix.yaml --start 4m17s --duration 30s --fast

# Encode with the macOS hardware encoder (see Video Codecs below)
./bin/mixvis --config mix.yaml --codec h264_videotoolbox

# Overlap GPU rendering with frame readback (see --pbo below)
./bin/mixvis --config mix.yaml --pbo

# Software-only encoder smoke test (no OpenGL context required)
./bin/mixvis --software-test --config mix.yaml
```

### Preview Controls

Keys for the `--preview` window. Audio plays through `ffplay` if it is on `PATH`; otherwise the preview runs silently.

| Key | Action |
| --- | --- |
| `j` / `k` | Jump to the next / previous shader transition (lands 2 s before it begins) |
| `<left>` / `<right>` | Seek back / forward 10 s |
| `<space>` | Pause / resume |
| `<esc>` / `q` | Quit |

### CLI Flags

| Flag | Default | Description |
| --- | --- | --- |
| `--config` | `mix.yaml` | Path to declarative mix YAML file |
| `--preview` | `false` | Show a live OpenGL preview window instead of encoding a video file |
| `--start` | `0` | Start of the slice to render, as a duration with a unit (e.g. `90s`, `2m26s`) |
| `--duration` | `0` | Length of the slice to render, as a duration with a unit (e.g. `15s`, `1m`; `0` = to the end of the mix) |
| `--dry-run` | `false` | Validate config and print timeline summary |
| `--resolution` | *(config)* | Override output resolution as `WxH` (e.g. `320x240`) |
| `--codec` | `libx264` | Video encoder: `libx264`, `h264_videotoolbox` or `h264_nvenc` (see [Video Codecs](#video-codecs)) |
| `--fast` | `false` | Quick, lower-quality encode for previews and review clips: `libx264` uses `ultrafast` at CRF 28 (instead of `medium` at CRF 18), audio is 128k AAC (instead of 320k), and `+faststart` is skipped. Hardware codecs use lower-quality settings too. On macOS, `--fast` defaults to `h264_videotoolbox` unless `--codec` is given |
| `--pbo` | `false` | Read frames back from the GPU asynchronously, overlapping rendering of frame *N* with readback of frame *N−1* instead of stalling on `gl.ReadPixels`. Uses two extra frames of VRAM. Helps most on discrete GPUs; expect little gain on unified-memory machines such as Apple Silicon |
| `--software-test` | `false` | Render synthetic color ramp to verify FFmpeg encoding |

### Video Codecs

| Codec | Encoder | Requires | Trade-offs |
| --- | --- | --- | --- |
| `libx264` (default) | Software (CPU) | Any `ffmpeg` build | Best quality for a given file size, with CRF quality control. Slowest. |
| `h264_videotoolbox` | Apple hardware encoder | macOS | Much faster and light on CPU. Fixed quality setting, and larger files for similar quality. |
| `h264_nvenc` | NVIDIA hardware encoder | NVIDIA GPU and an `ffmpeg` build with NVENC | Much faster and light on CPU. Quality and file size trade-offs are similar to VideoToolbox. |

`libx264` is the default because it runs wherever `ffmpeg` does and gives the best quality per file size, which suits a final render. Use a hardware codec when iterating or when render time matters more than file size. `--fast` lowers the quality of every codec.

### Shell Completion

```sh
source <(mixvis completion bash)   # ~/.bashrc
source <(mixvis completion zsh)    # ~/.zshrc
```

`fish` and `powershell` are also supported (`mixvis completion fish|powershell`).

## Configuration (`mix.yaml`)

Relative paths in the YAML (`audio`, `output`, `font_path`, `art`, `shader`, `image`) are resolved against the directory containing the YAML file, not the current working directory. Absolute paths are used as-is. A `shader` that isn't found on disk falls back to the built-in shader of the same file name.

```yaml
mix:
  audio: "./beats.flac"
  output: "./my_mix_visuals.mp4"
  width: 1920   # default: 1920
  height: 1080  # default: 1080
  fps: 60       # default: 60

overlay:
  waveform_style: "mirrored_bars" # mirrored_bars | line | bars | circular | spectrum | none
  # waveform_styles: ["mirrored_bars", "line", "bars", "circular", "spectrum"] # optional rotation pool
  # waveform_change_interval: 60  # seconds between automatic style changes (0 = off; default 60 if waveform_styles has >1 entry)
  position: "bottom"              # bottom | top
  # font_path: "./fonts/Inter.ttf" # optional TTF/OTF override
  # track_duration: 6.0           # seconds track card stays visible (0 = until next track)

visuals:
  # change_interval: 60.0         # max seconds between automatic shader changes (0 = track changes only)
  # transition_duration: 6.0      # cross-fade seconds for automatic shader changes
  # breakdown_detection: true     # switch to calmer shaders during sustained low-energy dips
  # vignette: 0.35                # edge-softening vignette 0..1 (0 = off)
  # image: "./logo.png"           # optional default image texture bound to uImage
  # calm_shaders: [...]           # optional override pool for breakdowns
  # energetic_shaders: [...]      # optional override pool for energetic sections
  # params:                       # optional global defaults for uParam1..3 (see below)
  #   param1:
  #     min: 0.2
  #     max: 0.9
  #     audio_reactive: true
  #     audio_source: "bass"      # bass | mid | high | rms | beat

tracks:
  - start: "00:00"
    artist: "Artist One"
    title: "Opening Track"
    art: "./covers/track1.jpg"
    shader: "neon_grid.frag"
    # image: "./logo.png"           # optional image texture bound to uImage
    # waveform_style: "circular"    # optional per-track waveform override
    transition: "dissolve"          # dissolve | noise_dissolve | radial | wipe | wipe_vertical | wipe_diagonal | zoom_blur | pixelate | swirl | blinds | clock
    transition_duration: 6.0        # seconds leading UP TO start
    # params:                       # optional per-track overrides for uParam1..3
    #   param2:
    #     audio_reactive: true
    #     audio_source: "mid"

# Optional explicit cues (overrides automatic shader rotation when shaders are specified)
# timeline:
#   - start: "01:30"
#     shader: "aurora_nebula.frag"
#     waveform_style: "spectrum"
#     transition: "radial"
#     transition_duration: 4.0
#     params:
#       param1:
#         min: 0.1
#         max: 0.8
#         audio_reactive: true
#         audio_source: "beat"
```

### Shader Parameters (`params` & `audio_reactive`)

Each track shader receives three evolving uniforms (`uParam1`, `uParam2`, `uParam3`) in `0..1`. You can tune them globally under `visuals.params` and override individual fields per track (`tracks[].params`) or per cue (`timeline[].params`).

| Field | Default | Description |
| --- | --- | --- |
| `min` | `0.0` | Lower bound (`0..1`) to map the parameter into |
| `max` | `1.0` | Upper bound (`0..1`) to map the parameter into |
| `audio_reactive` | `false` | When `true`, blends the slow sinusoidal drift with the chosen audio signal (`35%` drift + `65%` audio) |
| `audio_source` | `bass` / `mid` / `high` | Audio signal for `param1` / `param2` / `param3` respectively. One of `bass`, `mid`, `high`, `rms`, or `beat` |

Timestamps accept `SS`, `MM:SS`, or `HH:MM:SS` (with optional fractional seconds). If a track's cover image is missing or empty, a stylized gradient vinyl-disc placeholder is rendered automatically.

## Included Shaders & Transitions

`mixvis` ships with lots of built-in audio-reactive GLSL shaders (energetic and calm pools, with `320x200` preview images and `uParam1`–`uParam3` docs) — see the full catalog in [shaders/README.md](shaders/README.md).

### Transitions (`shaders/dissolve.frag`)

All transitions are GPU-composited with a single Y-flip and optional breathing vignette:

`dissolve` · `noise_dissolve` · `radial` · `wipe` · `wipe_vertical` · `wipe_diagonal` · `zoom_blur` · `pixelate` · `swirl` · `blinds` · `clock` (`clock:N` for `1..32` spokes, e.g. `clock:3`)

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

## Waveform Styles

The overlay draws a live audio-reactive waveform in one of five styles, or `none` to hide it. Set a default with `overlay.waveform_style`, rotate through a pool with `overlay.waveform_styles` and `waveform_change_interval`, or override it per track or timeline cue with `waveform_style`. When the style changes, the old and new waveforms are blended using that cue's `transition`.

| Style | Description |
| --- | --- |
| `mirrored_bars` (default) | Scrolling history of recent loudness, mirrored left and right from the centre and coloured by frequency band |
| `line` | Smooth mirrored envelope outline with a translucent fill |
| `bars` | Single-sided bars that follow the waveform, each with a falling peak cap |
| `spectrum` | Single-sided bars driven by the frequency spectrum, mirrored so bass sits in the centre and highs at both edges |
| `circular` | Ring of radial bars around the centre of the frame |

**`mirrored_bars`**

![mirrored_bars](docs/waveforms/mirrored_bars.jpg)

**`line`**

![line](docs/waveforms/line.jpg)

**`bars`**

![bars](docs/waveforms/bars.jpg)

**`spectrum`**

![spectrum](docs/waveforms/spectrum.jpg)

**`circular`**

![circular](docs/waveforms/circular.jpg)

Regenerate the images with `make waveforms`. It renders a short clip per style over a black background and saves a cropped frame to `docs/waveforms/`. It opens an OpenGL window, so it needs the same display access as a normal render. Set `AUDIO=/path/to/file` to use a different source track.

## Headless Linux / Docker

On servers without an attached display, run under `xvfb-run` so GLFW can acquire an OpenGL 3.3 Core context:

```sh
sudo apt-get install -y ffmpeg libgl1-mesa-dev xorg-dev xvfb
xvfb-run -a -s "-screen 0 1920x1080x24" ./bin/mixvis --config mix.yaml
```
