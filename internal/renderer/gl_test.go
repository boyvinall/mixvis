package renderer

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"mixvis/internal/audio"
	"mixvis/internal/config"
	"mixvis/internal/timeline"
)

// mainThreadCh dispatches closures to the OS main thread (required by macOS GLFW/OpenGL).
var mainThreadCh = make(chan func())

func TestMain(m *testing.M) {
	runtime.LockOSThread()

	exitCode := make(chan int, 1)
	go func() {
		exitCode <- m.Run()
	}()

	for {
		select {
		case fn := <-mainThreadCh:
			fn()
		case code := <-exitCode:
			os.Exit(code)
		}
	}
}

func runOnMain(fn func()) {
	done := make(chan struct{})
	mainThreadCh <- func() {
		defer close(done)
		fn()
	}
	<-done
}

func writeTempShader(t *testing.T, dir, name, src string) string {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.WriteFile(p, []byte(src), 0o600); err != nil {
		t.Fatalf("write temp shader %s: %v", name, err)
	}
	return p
}

func TestTransitionMode(t *testing.T) {
	cases := []struct {
		in   string
		want int32
	}{
		{"dissolve", 0},
		{"", 0},
		{"unknown", 0},
		{"noise_dissolve", 1},
		{"radial", 2},
		{"wipe", 3},
		{"wipe_vertical", 4},
		{"wipe_diagonal", 5},
		{"zoom_blur", 6},
		{"pixelate", 7},
		{"swirl", 8},
		{"blinds", 9},
		{"clock", 10},
		{"clock:3", 10},
	}
	for _, tc := range cases {
		if got := transitionMode(tc.in); got != tc.want {
			t.Errorf("transitionMode(%q) = %d, want %d", tc.in, got, tc.want)
		}
	}
	if mode, count := transitionModeAndCount("clock:3"); mode != 10 || count != 3 {
		t.Errorf("transitionModeAndCount(%q) = (%d, %d), want (10, 3)", "clock:3", mode, count)
	}
}

func TestRendererCompileAndYFlip(t *testing.T) {
	const (
		w = 64
		h = 64
	)

	dir := t.TempDir()
	// OpenGL bottom-left: top half (vUV.y > 0.5) is red, bottom half is blue.
	// After dissolve.frag Y-flip, row 0 (top in top-left image coords) must be red
	// and row h-1 (bottom) must be blue.
	topRedBotBlue := writeTempShader(t, dir, "split.frag", `#version 330 core
in vec2 vUV;
out vec4 FragColor;
void main() {
    if (vUV.y > 0.5) {
        FragColor = vec4(1.0, 0.0, 0.0, 1.0);
    } else {
        FragColor = vec4(0.0, 0.0, 1.0, 1.0);
    }
}
`)
	solidGreen := writeTempShader(t, dir, "green.frag", `#version 330 core
in vec2 vUV;
out vec4 FragColor;
void main() {
    FragColor = vec4(0.0, 1.0, 0.0, 1.0);
}
`)

	dissolvePath := filepath.Join("..", "..", "shaders", "dissolve.frag")
	neonPath := filepath.Join("..", "..", "shaders", "neon_grid.frag")
	tunnelPath := filepath.Join("..", "..", "shaders", "fractal_tunnel.frag")

	tracks := []config.Track{
		{Title: "Split", Shader: topRedBotBlue},
		{Title: "Green", Shader: solidGreen},
		{Title: "Neon", Shader: neonPath},
		{Title: "Tunnel", Shader: tunnelPath},
	}

	runOnMain(func() {
		r, err := NewWithDissolve(w, h, dissolvePath, tracks)
		if err != nil {
			t.Fatalf("NewWithDissolve failed: %v", err)
		}
		defer r.Close()

		buf := make([]byte, w*h*4)

		// 1. Verify Y-flip orientation on non-transition frame.
		err = r.RenderFrame(timeline.State{Active: tracks[0]}, 0, audio.FrameData{}, buf)
		if err != nil {
			t.Fatalf("RenderFrame split: %v", err)
		}
		topOff := (0*w + w/2) * 4
		botOff := ((h-1)*w + w/2) * 4
		if buf[topOff+0] < 240 || buf[topOff+2] > 15 {
			t.Errorf("top pixel = RGB(%d,%d,%d), want red (Y-flip broken?)", buf[topOff], buf[topOff+1], buf[topOff+2])
		}
		if buf[botOff+2] < 240 || buf[botOff+0] > 15 {
			t.Errorf("bottom pixel = RGB(%d,%d,%d), want blue (Y-flip broken?)", buf[botOff], buf[botOff+1], buf[botOff+2])
		}

		// 2. Verify all transition modes blend A -> B cleanly.
		for _, mode := range []string{"dissolve", "noise_dissolve", "radial", "wipe", "wipe_vertical", "wipe_diagonal", "zoom_blur", "pixelate", "swirl", "blinds", "clock", "clock:3"} {
			next := tracks[1]
			state := timeline.State{
				Active:             tracks[0],
				Next:               &next,
				InTransition:       true,
				TransitionProgress: 0.0,
				TransitionMode:     mode,
			}
			if err := r.RenderFrame(state, 1.0, audio.FrameData{}, buf); err != nil {
				t.Fatalf("RenderFrame mode=%s p=0: %v", mode, err)
			}
			if buf[topOff+0] < 240 || buf[topOff+1] > 15 {
				t.Errorf("mode=%s p=0: top pixel RGB(%d,%d,%d), want red", mode, buf[topOff], buf[topOff+1], buf[topOff+2])
			}

			state.TransitionProgress = 1.0
			if err := r.RenderFrame(state, 1.0, audio.FrameData{}, buf); err != nil {
				t.Fatalf("RenderFrame mode=%s p=1: %v", mode, err)
			}
			if buf[topOff+1] < 240 || buf[topOff+0] > 15 {
				t.Errorf("mode=%s p=1: top pixel RGB(%d,%d,%d), want green", mode, buf[topOff], buf[topOff+1], buf[topOff+2])
			}
		}

		// 3. Verify neon_grid and fractal_tunnel render non-black output.
		af := audio.FrameData{Bass: 0.8, Mid: 0.5, High: 0.4, Beat: 0.9}
		for _, tr := range tracks[2:] {
			if err := r.RenderFrame(timeline.State{Active: tr}, 2.5, af, buf); err != nil {
				t.Fatalf("RenderFrame %s: %v", tr.Shader, err)
			}
			nonZero := 0
			for i := 0; i < len(buf); i += 4 {
				if buf[i] > 5 || buf[i+1] > 5 || buf[i+2] > 5 {
					nonZero++
				}
			}
			if nonZero == 0 {
				t.Errorf("shader %s rendered completely black frame", tr.Shader)
			}
		}

		// 4. Close is idempotent.
		r.Close()
		r.Close()
	})
}

func TestShaderCompileErrorIncludesFile(t *testing.T) {
	dir := t.TempDir()
	badShader := writeTempShader(t, dir, "broken.frag", `#version 330 core
out vec4 FragColor;
void main() {
    FragColor = undeclared_symbol;
}
`)
	dissolvePath := filepath.Join("..", "..", "shaders", "dissolve.frag")
	runOnMain(func() {
		r, err := NewWithDissolve(32, 32, dissolvePath, []config.Track{{Title: "Bad", Shader: badShader}})
		if r != nil {
			r.Close()
		}
		if err == nil {
			t.Fatal("expected shader compile error, got nil")
		}
		if !strings.Contains(err.Error(), "broken.frag") {
			t.Errorf("error %q does not include shader file name", err.Error())
		}
	})
}

func TestRendererImageUniform(t *testing.T) {
	dir := t.TempDir()
	// Create a 2x2 PNG with red top row and blue bottom row.
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.SetRGBA(0, 0, color.RGBA{255, 0, 0, 255})
	img.SetRGBA(1, 0, color.RGBA{255, 0, 0, 255})
	img.SetRGBA(0, 1, color.RGBA{0, 0, 255, 255})
	img.SetRGBA(1, 1, color.RGBA{0, 0, 255, 255})
	imgPath := filepath.Join(dir, "test.png")
	f, err := os.Create(imgPath)
	if err != nil {
		t.Fatalf("create temp png: %v", err)
	}
	if err := png.Encode(f, img); err != nil {
		_ = f.Close()
		t.Fatalf("encode png: %v", err)
	}
	_ = f.Close()

	sampleShader := writeTempShader(t, dir, "sample_img.frag", `#version 330 core
in vec2 vUV;
out vec4 FragColor;
uniform sampler2D uImage;
uniform float uHasImage;
void main() {
    if (uHasImage > 0.5) {
        FragColor = texture(uImage, vUV);
    } else {
        FragColor = vec4(0.0, 1.0, 0.0, 1.0);
    }
}
`)
	dissolvePath := filepath.Join("..", "..", "shaders", "dissolve.frag")
	tracks := []config.Track{
		{Title: "WithImage", Shader: sampleShader, Image: imgPath},
		{Title: "NoImage", Shader: sampleShader},
	}

	const w, h = 16, 16
	runOnMain(func() {
		r, err := NewWithDissolve(w, h, dissolvePath, tracks)
		if err != nil {
			t.Fatalf("NewWithDissolve: %v", err)
		}
		defer r.Close()

		buf := make([]byte, w*h*4)
		// Track with image: top row red, bottom row blue (orientation preserved).
		if err := r.RenderFrame(timeline.State{Active: tracks[0]}, 0, audio.FrameData{}, buf); err != nil {
			t.Fatalf("RenderFrame WithImage: %v", err)
		}
		top := (0*w + w/2) * 4
		bot := ((h-1)*w + w/2) * 4
		if buf[top] < 240 || buf[top+2] > 15 {
			t.Errorf("WithImage top = RGB(%d,%d,%d), want red", buf[top], buf[top+1], buf[top+2])
		}
		if buf[bot+2] < 240 || buf[bot] > 15 {
			t.Errorf("WithImage bottom = RGB(%d,%d,%d), want blue", buf[bot], buf[bot+1], buf[bot+2])
		}

		// Track without image: uHasImage == 0 -> green fallback.
		if err := r.RenderFrame(timeline.State{Active: tracks[1]}, 0, audio.FrameData{}, buf); err != nil {
			t.Fatalf("RenderFrame NoImage: %v", err)
		}
		if buf[top+1] < 240 || buf[top] > 15 {
			t.Errorf("NoImage top = RGB(%d,%d,%d), want green", buf[top], buf[top+1], buf[top+2])
		}
	})
}
