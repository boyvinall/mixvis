package renderer

import (
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-gl/gl/v3.3-core/gl"

	"mixvis/internal/audio"
	"mixvis/internal/config"
	"mixvis/shaders"
)

// FullscreenVertShader renders a fullscreen quad and outputs normalized UV coordinates.
// Y-flipping for OpenGL (bottom-left) -> FFmpeg/gg (top-left) is performed in dissolve.frag.
const FullscreenVertShader = `#version 330 core
layout (location = 0) in vec2 aPos;
out vec2 vUV;

void main() {
    vUV = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
}
`

// Uniforms defines the standard shader uniform contract shared across all geometric shaders.
type Uniforms struct {
	Resolution [2]float32 // uResolution
	Time       float32    // uTime (seconds)
	SegTime    float32    // uSegTime (seconds since the segment became fully active; negative while it transitions in)
	Bass       float32    // uBass (0..1)
	Mid        float32    // uMid (0..1)
	High       float32    // uHigh (0..1)
	Beat       float32    // uBeat (0..1)
	Param1     float32    // uParam1 (0..1, slowly evolving per-shader parameter)
	Param2     float32    // uParam2 (0..1, slowly evolving per-shader parameter)
	Param3     float32    // uParam3 (0..1, slowly evolving per-shader parameter)
}

type trackProgram struct {
	id          uint32
	uResolution int32
	uTime       int32
	uSegTime    int32
	uBass       int32
	uMid        int32
	uHigh       int32
	uBeat       int32
	uParam1     int32
	uParam2     int32
	uParam3     int32
	uPrevFrame  int32
	uImage      int32
	uHasImage   int32
}

// evolvingParamsWithConfig computes uParam1..3 using optional per-segment min/max
// bounds and audio reactivity settings.
func evolvingParamsWithConfig(timeSec, segmentStart float64, cfg *config.ShaderParams, af audio.FrameData) (p1, p2, p3 float32) {
	dt := timeSec - segmentStart
	phase := segmentStart * 0.17
	raw1 := 0.5 + 0.5*math.Sin(dt*0.21+phase)
	raw2 := 0.5 + 0.5*math.Sin(dt*0.13+phase*1.7+2.094)
	raw3 := 0.5 + 0.5*math.Sin(dt*0.09+phase*2.3+4.188)

	var c1, c2, c3 *config.ParamConfig
	if cfg != nil {
		c1, c2, c3 = cfg.Param1, cfg.Param2, cfg.Param3
	}
	return shapeParam(raw1, c1, af, "bass"),
		shapeParam(raw2, c2, af, "mid"),
		shapeParam(raw3, c3, af, "high")
}

func shapeParam(raw float64, pc *config.ParamConfig, af audio.FrameData, defaultSrc string) float32 {
	if pc == nil {
		return float32(raw)
	}
	val := raw
	if pc.AudioReactive != nil && *pc.AudioReactive {
		src := pc.AudioSource
		if src == "" {
			src = defaultSrc
		}
		sig := audioSignal(af, src)
		val = 0.35*raw + 0.65*sig
	}
	minV := 0.0
	maxV := 1.0
	if pc.Min != nil {
		minV = *pc.Min
	}
	if pc.Max != nil {
		maxV = *pc.Max
	}
	if maxV < minV {
		maxV = minV
	}
	out := minV + val*(maxV-minV)
	if out < 0 {
		out = 0
	}
	if out > 1 {
		out = 1
	}
	return float32(out)
}

func audioSignal(af audio.FrameData, source string) float64 {
	var v float64
	switch source {
	case "mid":
		v = af.Mid
	case "high":
		v = af.High
	case "rms":
		v = af.RMS
	case "beat":
		v = af.Beat
	default:
		v = af.Bass
	}
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

type dissolveProgram struct {
	id        uint32
	uTexA     int32
	uTexB     int32
	uProgress int32
	uMode     int32
	uCount    int32
	uVignette int32
}

// evolvingVignette gently breathes around base in [0..1] when base > 0.
func evolvingVignette(base, timeSec float64) float32 {
	if base <= 0 {
		return 0
	}
	v := base * (1.0 + 0.25*math.Sin(timeSec*0.165))
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return float32(v)
}

// Transition mode constants matching shaders/dissolve.frag uMode.
const (
	modeDissolve      int32 = 0
	modeNoiseDissolve int32 = 1
	modeRadial        int32 = 2
	modeWipe          int32 = 3
	modeWipeVertical  int32 = 4
	modeWipeDiagonal  int32 = 5
	modeZoomBlur      int32 = 6
	modePixelate      int32 = 7
	modeSwirl         int32 = 8
	modeBlinds        int32 = 9
	modeClock         int32 = 10
)

func transitionMode(mode string) int32 {
	m, _ := transitionModeAndCount(mode)
	return m
}

func transitionModeAndCount(spec string) (mode, count int32) {
	base, n, err := config.ParseTransition(spec)
	if err != nil {
		return modeDissolve, 1
	}
	count = int32(n)
	switch base {
	case "noise_dissolve":
		return modeNoiseDissolve, count
	case "radial":
		return modeRadial, count
	case "wipe":
		return modeWipe, count
	case "wipe_vertical":
		return modeWipeVertical, count
	case "wipe_diagonal":
		return modeWipeDiagonal, count
	case "zoom_blur":
		return modeZoomBlur, count
	case "pixelate":
		return modePixelate, count
	case "swirl":
		return modeSwirl, count
	case "blinds":
		return modeBlinds, count
	case "clock":
		return modeClock, count
	default:
		return modeDissolve, 1
	}
}

// LoadFragmentSource reads a GLSL fragment shader from disk, falling back to the
// built-in embedded shaders when the file does not exist on disk.
func LoadFragmentSource(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err == nil {
		return string(b), nil
	}
	if errors.Is(err, os.ErrNotExist) {
		if embedded, ok := readEmbeddedShader(path); ok {
			return string(embedded), nil
		}
	}
	return "", fmt.Errorf("read shader %q: %w", path, err)
}

func readEmbeddedShader(path string) ([]byte, bool) {
	slash := filepath.ToSlash(path)
	name := strings.TrimPrefix(slash, "./")
	name = strings.TrimPrefix(name, "shaders/")
	if b, err := shaders.FS.ReadFile(name); err == nil {
		return b, true
	}
	if b, err := shaders.FS.ReadFile(filepath.Base(slash)); err == nil {
		return b, true
	}
	return nil, false
}

func newTrackProgram(fragPath string) (trackProgram, error) {
	fragSrc, err := LoadFragmentSource(fragPath)
	if err != nil {
		return trackProgram{}, err
	}
	id, err := linkProgram(FullscreenVertShader, fragSrc, fragPath)
	if err != nil {
		return trackProgram{}, err
	}
	return trackProgram{
		id:          id,
		uResolution: gl.GetUniformLocation(id, gl.Str("uResolution\x00")),
		uTime:       gl.GetUniformLocation(id, gl.Str("uTime\x00")),
		uSegTime:    gl.GetUniformLocation(id, gl.Str("uSegTime\x00")),
		uBass:       gl.GetUniformLocation(id, gl.Str("uBass\x00")),
		uMid:        gl.GetUniformLocation(id, gl.Str("uMid\x00")),
		uHigh:       gl.GetUniformLocation(id, gl.Str("uHigh\x00")),
		uBeat:       gl.GetUniformLocation(id, gl.Str("uBeat\x00")),
		uParam1:     gl.GetUniformLocation(id, gl.Str("uParam1\x00")),
		uParam2:     gl.GetUniformLocation(id, gl.Str("uParam2\x00")),
		uParam3:     gl.GetUniformLocation(id, gl.Str("uParam3\x00")),
		uPrevFrame:  gl.GetUniformLocation(id, gl.Str("uPrevFrame\x00")),
		uImage:      gl.GetUniformLocation(id, gl.Str("uImage\x00")),
		uHasImage:   gl.GetUniformLocation(id, gl.Str("uHasImage\x00")),
	}, nil
}

func (p trackProgram) applyUniforms(u Uniforms) {
	if p.uResolution >= 0 {
		gl.Uniform2f(p.uResolution, u.Resolution[0], u.Resolution[1])
	}
	if p.uTime >= 0 {
		gl.Uniform1f(p.uTime, u.Time)
	}
	if p.uSegTime >= 0 {
		gl.Uniform1f(p.uSegTime, u.SegTime)
	}
	if p.uBass >= 0 {
		gl.Uniform1f(p.uBass, u.Bass)
	}
	if p.uMid >= 0 {
		gl.Uniform1f(p.uMid, u.Mid)
	}
	if p.uHigh >= 0 {
		gl.Uniform1f(p.uHigh, u.High)
	}
	if p.uBeat >= 0 {
		gl.Uniform1f(p.uBeat, u.Beat)
	}
	if p.uParam1 >= 0 {
		gl.Uniform1f(p.uParam1, u.Param1)
	}
	if p.uParam2 >= 0 {
		gl.Uniform1f(p.uParam2, u.Param2)
	}
	if p.uParam3 >= 0 {
		gl.Uniform1f(p.uParam3, u.Param3)
	}
	if p.uPrevFrame >= 0 {
		gl.Uniform1i(p.uPrevFrame, 2)
	}
	if p.uImage >= 0 {
		gl.Uniform1i(p.uImage, 3)
	}
}

func newDissolveProgram(fragPath string) (dissolveProgram, error) {
	fragSrc, err := LoadFragmentSource(fragPath)
	if err != nil {
		return dissolveProgram{}, err
	}
	id, err := linkProgram(FullscreenVertShader, fragSrc, fragPath)
	if err != nil {
		return dissolveProgram{}, err
	}
	return dissolveProgram{
		id:        id,
		uTexA:     gl.GetUniformLocation(id, gl.Str("uTexA\x00")),
		uTexB:     gl.GetUniformLocation(id, gl.Str("uTexB\x00")),
		uProgress: gl.GetUniformLocation(id, gl.Str("uProgress\x00")),
		uMode:     gl.GetUniformLocation(id, gl.Str("uMode\x00")),
		uCount:    gl.GetUniformLocation(id, gl.Str("uCount\x00")),
		uVignette: gl.GetUniformLocation(id, gl.Str("uVignette\x00")),
	}, nil
}

func linkProgram(vertSource, fragSource, fragLabel string) (uint32, error) {
	vert, err := compileShader(gl.VERTEX_SHADER, vertSource, "fullscreen.vert")
	if err != nil {
		return 0, err
	}
	defer gl.DeleteShader(vert)

	frag, err := compileShader(gl.FRAGMENT_SHADER, fragSource, fragLabel)
	if err != nil {
		return 0, err
	}
	defer gl.DeleteShader(frag)

	program := gl.CreateProgram()
	gl.AttachShader(program, vert)
	gl.AttachShader(program, frag)
	gl.LinkProgram(program)

	var status int32
	gl.GetProgramiv(program, gl.LINK_STATUS, &status)
	if status == gl.FALSE {
		var logLen int32
		gl.GetProgramiv(program, gl.INFO_LOG_LENGTH, &logLen)
		msg := strings.Repeat("\x00", int(logLen)+1)
		gl.GetProgramInfoLog(program, logLen, nil, gl.Str(msg))
		gl.DeleteProgram(program)
		return 0, fmt.Errorf("link shader program %q: %s", fragLabel, strings.TrimSpace(msg))
	}
	return program, nil
}

func compileShader(shaderType uint32, source, label string) (uint32, error) {
	shader := gl.CreateShader(shaderType)
	csources, free := gl.Strs(source + "\x00")
	gl.ShaderSource(shader, 1, csources, nil)
	free()
	gl.CompileShader(shader)

	var status int32
	gl.GetShaderiv(shader, gl.COMPILE_STATUS, &status)
	if status == gl.FALSE {
		var logLen int32
		gl.GetShaderiv(shader, gl.INFO_LOG_LENGTH, &logLen)
		msg := strings.Repeat("\x00", int(logLen)+1)
		gl.GetShaderInfoLog(shader, logLen, nil, gl.Str(msg))
		gl.DeleteShader(shader)
		return 0, fmt.Errorf("compile shader %q:\n%s", label, strings.TrimSpace(msg))
	}
	return shader, nil
}
