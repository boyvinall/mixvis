# Built-in Shaders

All GLSL `#version 330 core` fragment shaders in this directory are embedded directly into the `mixvis` binary (`shaders/embed.go`). Reference them by filename in `mix.yaml` (e.g. `shader: "neon_grid.frag"`).

## Standard Uniform Contract

Every track shader receives:

| Uniform | Type | Range / Meaning |
| --- | --- | --- |
| `uResolution` | `vec2` | Output frame size in pixels |
| `uTime` | `float` | Render timestamp in seconds |
| `uSegTime` | `float` | Seconds since the segment became fully active (`StartSec`); negative while it is still transitioning in |
| `uBass` | `float` | Smoothed 20–250 Hz energy (`0..1`) |
| `uMid` | `float` | Smoothed 250–2000 Hz energy (`0..1`) |
| `uHigh` | `float` | Smoothed 2000–16000 Hz energy (`0..1`) |
| `uBeat` | `float` | Beat/onset impulse envelope (`0..1`) |
| `uParam1` | `float` | Slowly evolving parameter (`0..1`, phase-seeded per segment) |
| `uParam2` | `float` | Slowly evolving parameter (`0..1`, phase-seeded per segment) |
| `uParam3` | `float` | Slowly evolving parameter (`0..1`, phase-seeded per segment) |
| `uPrevFrame` | `sampler2D` | Previous un-flipped rendered frame (texture unit `2`, opt-in for feedback shaders) |
| `uImage` | `sampler2D` | Optional image texture loaded from `image:` in YAML (`visuals`, `tracks[]`, or `timeline[]`, texture unit `3`) |
| `uHasImage` | `float` | `1.0` when `uImage` is set for the active segment, `0.0` otherwise |

## Evolving Parameters by Shader

| Shader | Preview | Pool | `uParam1` | `uParam2` | `uParam3` |
| --- | --- | --- | --- | --- | --- |
| `neon_grid.frag` | ![neon_grid](previews/neon_grid.jpg) | Energetic | Grid scroll speed | Sun size | Neon hue balance (cyan ↔ magenta) |
| `fractal_tunnel.frag` | ![fractal_tunnel](previews/fractal_tunnel.jpg) | Energetic | Twist intensity | Radial spoke count (6–12) | Color palette shift |
| `plasma_rings.frag` | ![plasma_rings](previews/plasma_rings.jpg) | Energetic | Ring spatial frequency | Emitter orbit spread | Palette phase offset |
| `voronoi_cells.frag` | ![voronoi_cells](previews/voronoi_cells.jpg) | Energetic | Cell density scale | Border glow sharpness | Edge palette shift |
| `wireframe_terrain.frag` | ![wireframe_terrain](previews/wireframe_terrain.jpg) | Energetic | Terrain ridge height | Forward scroll speed | Grid color balance (cyan ↔ magenta) |
| `kaleidoscope.frag` | ![kaleidoscope](previews/kaleidoscope.jpg) | Energetic | Symmetry fold count (6–12) | Fractal zoom factor | Palette phase offset |
| `raymarched_shapes.frag` | ![raymarched_shapes](previews/raymarched_shapes.jpg) | Energetic | Octahedron ↔ sphere morph | Orbiting ring radius | Glow color shift (cyan ↔ magenta) |
| `arena_lasers.frag` | ![arena_lasers](previews/arena_lasers.jpg) | Energetic | Laser sweep amplitude | Atmospheric haze density | Beam color mix (cyan ↔ magenta) |
| `monolith_corridor.frag` | ![monolith_corridor](previews/monolith_corridor.jpg) | Energetic | Camera forward speed | Pillar spacing along Z | Strip accent color (cyan ↔ magenta) |
| `downspiral.frag` | ![downspiral](previews/downspiral.jpg) | Energetic | Spiral twist tightness | Arm count (1–8) | Palette phase offset |
| `gyroid_tunnel.frag` | ![gyroid_tunnel](previews/gyroid_tunnel.jpg) | Energetic | Gyroid spatial density | Lattice wall thickness | Palette shift |
| `apollonian_fractal.frag` | ![apollonian_fractal](previews/apollonian_fractal.jpg) | Energetic | Fractal folding scale | Lattice drift speed | Palette shift |
| `hex_circuit.frag` | ![hex_circuit](previews/hex_circuit.jpg) | Energetic | Hex grid scale | Pulse ripple speed | Accent balance (cyan ↔ amber/magenta) |
| `radial_hud.frag` | ![radial_hud](previews/radial_hud.jpg) | Energetic | Outer bar count density | Rotation speed | Hue balance (cyan ↔ magenta) |
| `milkdrop_trails.frag` | ![milkdrop_trails](previews/milkdrop_trails.jpg) | Energetic | Feedback swirl twist rate | Trail persistence / zoom speed | Palette shift |
| `truchet_weave.frag` | ![truchet_weave](previews/truchet_weave.jpg) | Energetic | Tile grid density | Flow pulse speed | Palette phase shift |
| `moire_grid.frag` | ![moire_grid](previews/moire_grid.jpg) | Energetic | Grid line frequency | Angular interference offset | Palette shift |
| `mandelbox_flythrough.frag` | ![mandelbox_flythrough](previews/mandelbox_flythrough.jpg) | Energetic | Fractal folding scale | Flythrough speed | Neon glow palette shift |
| `kifs_crystal.frag` | ![kifs_crystal](previews/kifs_crystal.jpg) | Energetic | Mirror fold angle | Rotation speed | Prismatic dispersion shift |
| `crt_scanline_matrix.frag` | ![crt_scanline_matrix](previews/crt_scanline_matrix.jpg) | Energetic | CRT barrel curvature | Chromatic split strength | Phosphor palette shift |
| `video_synth.frag` | ![video_synth](previews/video_synth.jpg) | Energetic | Raster displacement amplitude | Feedback trail persistence | Video synth hue shift |
| `neon_ocean.frag` | ![neon_ocean](previews/neon_ocean.jpg) | Energetic | Wave choppiness / height | Forward travel speed | Sky & reflection palette shift |
| `menger_sponge.frag` | ![menger_sponge](previews/menger_sponge.jpg) | Energetic | Camera forward speed | Lattice warp / twist | Accent palette shift |
| `solar_flare.frag` | ![solar_flare](previews/solar_flare.jpg) | Energetic | Corona turbulence intensity | Flare radius scale | Plasma temperature (amber/gold ↔ cyan/violet) |
| `lightning_arcs.frag` | ![lightning_arcs](previews/lightning_arcs.jpg) | Energetic | Arc jitter intensity | Branch count (2–5) | Plasma hue shift (electric blue ↔ violet/amber) |
| `matrix_rain.frag` | ![matrix_rain](previews/matrix_rain.jpg) | Energetic | Column density | Rain fall speed | Glyph tint (green ↔ cyan/magenta) |
| `isometric_city.frag` | ![isometric_city](previews/isometric_city.jpg) | Energetic | City grid scale | Flyover direction (0–180°) | Neon district palette shift |
| `op_art_wave.frag` | ![op_art_wave](previews/op_art_wave.jpg) | Energetic | Stripe density | Sphere bulge strength | Tint shift (monochrome ↔ duotone neon) |
| `hyperspace_stars.frag` | ![hyperspace_stars](previews/hyperspace_stars.jpg) | Energetic | Travel speed | Star trail length (0 = pinpoint stars, 1 = long warp trails) | Color temperature (classic white/blue ↔ cyan/magenta) |
| `bouncing_ball.frag` | ![bouncing_ball](previews/bouncing_ball.jpg) | Energetic | Bounce speed / tempo | Ball radius scale | Palette shift (classic Amiga red/white ↔ neon cyan/magenta) |
| `pulsing_checkerboard.frag` | ![pulsing_checkerboard](previews/pulsing_checkerboard.jpg) | Energetic | Rotation speed | Checkerboard density / scale | Palette shift (monochrome ↔ neon duotone) |
| `prism_rings.frag` | ![prism_rings](previews/prism_rings.jpg) | Energetic | Horizon tilt angle | Ring density & travel speed | Rainbow spectrum phase offset |
| `rave_eye.frag` | ![rave_eye](previews/rave_eye.jpg) | Energetic | Blink rate / speed | Iris spiral twist & detail intensity | Rave palette shift (acid cyan/magenta/lime ↔ hot pink/gold/UV violet) |
| `acid_smiley.frag` | ![acid_smiley](previews/acid_smiley.jpg) | Energetic | Sunburst ray count & rotation speed | Acid melt / drip wobble intensity | Palette shift (acid yellow/magenta/black ↔ UV lime/cyan/violet) |
| `speaker_wall.frag` | ![speaker_wall](previews/speaker_wall.jpg) | Energetic | Stack grid density / zoom | Bass cone excursion & cabinet shake intensity | LED VU & UV rim palette (amber/red/green ↔ acid cyan/magenta/lime) |
| `aurora_nebula.frag` | ![aurora_nebula](previews/aurora_nebula.jpg) | Calm | Nebula warp intensity | Aurora curtain spread | Color balance (emerald ↔ violet) |
| `metaballs.frag` | ![metaballs](previews/metaballs.jpg) | Calm | Blob radius scale | Orbit spread | Palette phase offset |
| `starfield.frag` | ![starfield](previews/starfield.jpg) | Calm | Warp speed multiplier | Camera roll rate | Streak intensity |
| `oscilloscope.frag` | ![oscilloscope](previews/oscilloscope.jpg) | Calm | Lissajous X harmonic ratio (2–5) | Polar ring radius | Phosphor hue shift (green ↔ cyan) |
| `ember_gate.frag` | ![ember_gate](previews/ember_gate.jpg) | Calm | Portal ring radius | Turbulence distortion | Ember color mix (magenta ↔ amber) |
| `liquid_chrome.frag` | ![liquid_chrome](previews/liquid_chrome.jpg) | Calm | Domain warp swirl intensity | Iridescent film frequency | Spectrum phase shift |
| `caustics.frag` | ![caustics](previews/caustics.jpg) | Calm | Caustic cell scale | Caustic web sharpness | Water tint (teal ↔ indigo) |
| `volumetric_clouds.frag` | ![volumetric_clouds](previews/volumetric_clouds.jpg) | Calm | Cloud billow scale | Drift speed | Internal glow (amber ↔ violet/cyan) |
| `reaction_diffusion.frag` | ![reaction_diffusion](previews/reaction_diffusion.jpg) | Calm | Diffusion spread | Advection swirl speed | Organic color tint shift |
| `oil_slick.frag` | ![oil_slick](previews/oil_slick.jpg) | Calm | Domain warp intensity | Flow drift speed | Marble palette shift |
| `accretion_disk.frag` | ![accretion_disk](previews/accretion_disk.jpg) | Calm | Event horizon radius | Disk swirl speed | Disk color temperature (amber ↔ violet/cyan) |
| `water_ripples.frag` | ![water_ripples](previews/water_ripples.jpg) | Calm | Ripple spatial frequency | Wave propagation speed | Water tint (teal ↔ sapphire/violet) |
| `sacred_mandala.frag` | ![sacred_mandala](previews/sacred_mandala.jpg) | Calm | Petal symmetry count (3–12) | Breathing zoom factor | Palette shift (gold/cyan ↔ rose/violet) |
| `flow_ribbons.frag` | ![flow_ribbons](previews/flow_ribbons.jpg) | Calm | Curl flow frequency | Ribbon trail persistence | Ink palette shift |
| `stained_glass.frag` | ![stained_glass](previews/stained_glass.jpg) | Calm | Pane density scale | Sunlight drift speed | Glass palette shift |
| `halftone_dots.frag` | ![halftone_dots](previews/halftone_dots.jpg) | Calm | Dot screen density | Gradient drift speed | Pop-art palette shift |
| `strange_attractor.frag` | ![strange_attractor](previews/strange_attractor.jpg) | Calm | Attractor harmonic warp | Trail persistence | Phase-space palette shift |
| `hyperbolic_tile.frag` | ![hyperbolic_tile](previews/hyperbolic_tile.jpg) | Calm | Hyperbolic ring density | Rotation & breathing speed | Palette shift |
| `rainbow_prism.frag` | ![rainbow_prism](previews/rainbow_prism.jpg) | Calm | Multi-axis rotation speed | Rainbow spectrum cycle speed | Shape morph (rounded cube ↔ faceted octahedron); uses `uImage` on a rotating 3D slab when `image:` is set |
| `crack_in_time.frag` | ![crack_in_time](previews/crack_in_time.jpg) | Explicit | Rift opening width | Energy flare & shaft intensity | Rift palette (golden regeneration ↔ cyan/white temporal tear) |
| `gallifreyan.frag` | ![gallifreyan](previews/gallifreyan.jpg) | Explicit | Ring zoom / breathing scale | Glow & brass sheen intensity | Palette (Gallifreyan gold/amber ↔ temporal cyan/gold) |
| `slit_scan_vortex.frag` | ![slit_scan_vortex](previews/slit_scan_vortex.jpg) | Explicit | Tunnel curvature / sway amplitude | Ribbon streak density & glow | Palette (1974 prism blue/magenta/cyan ↔ fiery golden/violet) |
| `tardis.frag` | ![tardis](previews/tardis.jpg) | Explicit | Box scale / tumble angle offset | Vortex turbulence & glow intensity | Vortex palette (classic blue/violet ↔ golden/cyan) |
| `black.frag` | ![black](previews/black.jpg) | Explicit | *(unused)* | *(unused)* | *(unused)* — solid black frame (fade-to-black target) |
| `sunrise.frag` | ![sunrise](previews/sunrise.jpg) | Explicit | *(unused)* — sun starts mid-screen and sets over 2m30s | Cloud cover & god-ray intensity | Sky warmth (golden dawn ↔ rose/violet sunrise) |

> **Note:** Shaders marked `Explicit` are not part of the default `calm_shaders` or `energetic_shaders` automatic rotation pools and are used when referenced directly in `mix.yaml`.

## Transitions (`dissolve.frag`)

All transitions blend `uTexA` → `uTexB` using `uProgress` (`0..1`) and `uMode`, apply the single GPU Y-flip, and finish with the breathing edge vignette (`uVignette`). Automatic mid-track rotations cycle through all 11 modes in order.

| YAML value | `uMode` | Effect |
| --- | --- | --- |
| `dissolve` *(default)* | `0` | Smooth `smoothstep` crossfade |
| `noise_dissolve` | `1` | Multi-scale smooth value-noise dissolve |
| `radial` | `2` | Soft radial iris wipe expanding from the center |
| `wipe` | `3` | Soft left-to-right horizontal wipe |
| `wipe_vertical` | `4` | Soft top-to-bottom vertical wipe |
| `wipe_diagonal` | `5` | Soft diagonal wipe from top-left to bottom-right |
| `zoom_blur` | `6` | Punchy radial zoom-blur crossfade peaking at the midpoint |
| `pixelate` | `7` | Retro mosaic/pixelation crossfade peaking at the midpoint |
| `swirl` | `8` | Hypnotic vortex twist dissolve centered on the frame |
| `blinds` | `9` | Horizontal Venetian-blinds slat wipe (8 slats) |
| `clock` / `clock:N` | `10` | Clockwise radial sweep starting from 12 o'clock; optional `:N` (`1..32`, default `1`) sets the number of evenly spaced sweeping spokes (e.g. `clock:3`) |
