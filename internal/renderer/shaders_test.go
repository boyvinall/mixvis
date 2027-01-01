package renderer

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mixvis/internal/audio"
	"mixvis/internal/config"
)

func TestLoadFragmentSourceEmbedded(t *testing.T) {
	// Ensure tests don't accidentally hit a relative shaders/ directory on disk.
	tmp := t.TempDir()
	origWD, err := os.Getwd()
	if err != nil {
		t.Fatalf("getwd: %v", err)
	}
	if err := os.Chdir(tmp); err != nil {
		t.Fatalf("chdir %s: %v", tmp, err)
	}
	t.Cleanup(func() { _ = os.Chdir(origWD) })

	cases := []string{
		DefaultDissolveShader,
		"dissolve.frag",
		"./shaders/neon_grid.frag",
		"../shaders/fractal_tunnel.frag",
		"/nonexistent/project/shaders/plasma_rings.frag",
		"/nonexistent/project/shaders/voronoi_cells.frag",
		"/nonexistent/project/shaders/wireframe_terrain.frag",
		"/nonexistent/retro-breaks/neon_grid.frag",
		"kaleidoscope.frag",
		"metaballs.frag",
		"aurora_nebula.frag",
		"raymarched_shapes.frag",
		"starfield.frag",
		"oscilloscope.frag",
		"arena_lasers.frag",
		"monolith_corridor.frag",
		"downspiral.frag",
		"ember_gate.frag",
		"gyroid_tunnel.frag",
		"apollonian_fractal.frag",
		"hex_circuit.frag",
		"radial_hud.frag",
		"liquid_chrome.frag",
		"caustics.frag",
		"volumetric_clouds.frag",
		"milkdrop_trails.frag",
		"reaction_diffusion.frag",
		"truchet_weave.frag",
		"moire_grid.frag",
		"mandelbox_flythrough.frag",
		"kifs_crystal.frag",
		"crt_scanline_matrix.frag",
		"video_synth.frag",
		"neon_ocean.frag",
		"oil_slick.frag",
		"accretion_disk.frag",
		"water_ripples.frag",
		"sacred_mandala.frag",
		"flow_ribbons.frag",
		"menger_sponge.frag",
		"solar_flare.frag",
		"lightning_arcs.frag",
		"matrix_rain.frag",
		"isometric_city.frag",
		"op_art_wave.frag",
		"stained_glass.frag",
		"halftone_dots.frag",
		"strange_attractor.frag",
		"hyperbolic_tile.frag",
		"hyperspace_stars.frag",
		"bouncing_ball.frag",
		"rainbow_prism.frag",
		"pulsing_checkerboard.frag",
		"prism_rings.frag",
		"rave_eye.frag",
		"acid_smiley.frag",
		"speaker_wall.frag",
	}
	for _, path := range cases {
		src, err := LoadFragmentSource(path)
		if err != nil {
			t.Errorf("LoadFragmentSource(%q) unexpected error: %v", path, err)
			continue
		}
		if !strings.Contains(src, "#version 330 core") {
			t.Errorf("LoadFragmentSource(%q) missing GLSL header", path)
		}
	}

	if _, err := LoadFragmentSource(filepath.Join(tmp, "does_not_exist.frag")); err == nil {
		t.Error("expected error for missing custom shader path, got nil")
	}
}

func TestLoadFragmentSourcePrefersDisk(t *testing.T) {
	dir := t.TempDir()
	p := writeTempShader(t, dir, "dissolve.frag", "// custom override")
	src, err := LoadFragmentSource(p)
	if err != nil {
		t.Fatalf("LoadFragmentSource(%q): %v", p, err)
	}
	if src != "// custom override" {
		t.Errorf("got %q, want disk override", src)
	}
}

func TestEvolvingParamsWithConfig(t *testing.T) {
	f64 := func(v float64) *float64 { return &v }
	bval := func(v bool) *bool { return &v }

	sp := &config.ShaderParams{
		Param1: &config.ParamConfig{Min: f64(0.2), Max: f64(0.4), AudioReactive: bval(false)},
		Param2: &config.ParamConfig{Min: f64(0.0), Max: f64(1.0), AudioReactive: bval(true), AudioSource: "bass"},
		Param3: &config.ParamConfig{Min: f64(0.7), Max: f64(0.7)},
	}

	lowAF := audio.FrameData{Bass: 0.0, Mid: 0.0, High: 0.0}
	highAF := audio.FrameData{Bass: 1.0, Mid: 0.0, High: 0.0}

	p1Low, p2Low, p3Low := evolvingParamsWithConfig(10, 0, sp, lowAF)
	_, p2High, _ := evolvingParamsWithConfig(10, 0, sp, highAF)

	if p1Low < 0.2 || p1Low > 0.4 {
		t.Errorf("param1=%v outside [0.2, 0.4]", p1Low)
	}
	if p3Low != 0.7 {
		t.Errorf("param3=%v; want fixed 0.7", p3Low)
	}
	if p2High <= p2Low {
		t.Errorf("expected audio-reactive param2 to increase with bass: low=%v high=%v", p2Low, p2High)
	}
}
