package renderer

import (
	"fmt"
	"image"
	"image/draw"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"os"
	"unsafe"

	"github.com/go-gl/gl/v3.3-core/gl"
	"github.com/go-gl/glfw/v3.3/glfw"

	"mixvis/internal/audio"
	"mixvis/internal/config"
	"mixvis/internal/timeline"
)

// DefaultDissolveShader is the default transition/Y-flip shader path.
const DefaultDissolveShader = "shaders/dissolve.frag"

type fbo struct {
	id  uint32
	tex uint32
}

// Options configures Renderer creation.
type Options struct {
	DissolvePath string // Optional override for dissolve fragment shader (defaults to DefaultDissolveShader)
	Visible      bool   // Show a visible, resizable OpenGL preview window instead of a hidden context
}

// Renderer manages the GLFW/OpenGL context, offscreen FBOs, and compiled GLSL programs.
// All methods MUST be called on the main OS thread (runtime.LockOSThread).
type Renderer struct {
	width      int
	height     int
	window     *glfw.Window
	quadVAO    uint32
	quadVBO    uint32
	fboA       fbo
	fboB       fbo
	fboOut     fbo
	fboPrev    fbo
	dissolve   dissolveProgram
	programs   map[string]trackProgram
	images     map[string]uint32
	emptyTex   uint32
	displayTex uint32
	vignette   float64
	pbos       [2]uint32
	pboIdx     int
	pboPrimed  bool
	closed     bool
}

// New initializes the offscreen OpenGL context and compiles all track shaders + dissolve.frag.
func New(width, height int, tracks []config.Track) (*Renderer, error) {
	return NewWithOptions(width, height, Options{DissolvePath: DefaultDissolveShader}, tracks)
}

// NewWithDissolve is like New but allows specifying the dissolve fragment shader path.
func NewWithDissolve(width, height int, dissolvePath string, tracks []config.Track) (*Renderer, error) {
	return NewWithOptions(width, height, Options{DissolvePath: dissolvePath}, tracks)
}

// NewWithOptions initializes the OpenGL context using opts and compiles all track shaders + dissolve.frag.
func NewWithOptions(width, height int, opts Options, tracks []config.Track) (*Renderer, error) {
	if width <= 0 || height <= 0 {
		return nil, fmt.Errorf("invalid renderer dimensions: %dx%d", width, height)
	}
	dissolvePath := opts.DissolvePath
	if dissolvePath == "" {
		dissolvePath = DefaultDissolveShader
	}

	if err := glfw.Init(); err != nil {
		return nil, fmt.Errorf("init glfw: %w", err)
	}

	visible := glfw.False
	resizable := glfw.False
	if opts.Visible {
		visible = glfw.True
		resizable = glfw.True
	}
	glfw.WindowHint(glfw.Visible, visible)
	glfw.WindowHint(glfw.Resizable, resizable)
	glfw.WindowHint(glfw.ContextVersionMajor, 3)
	glfw.WindowHint(glfw.ContextVersionMinor, 3)
	glfw.WindowHint(glfw.OpenGLProfile, glfw.OpenGLCoreProfile)
	glfw.WindowHint(glfw.OpenGLForwardCompatible, glfw.True)

	window, err := glfw.CreateWindow(width, height, "mixvis", nil, nil)
	if err != nil {
		glfw.Terminate()
		return nil, fmt.Errorf("create glfw window: %w", err)
	}
	window.MakeContextCurrent()
	if opts.Visible {
		glfw.SwapInterval(1)
	}

	if err := gl.Init(); err != nil {
		window.Destroy()
		glfw.Terminate()
		return nil, fmt.Errorf("init gl: %w", err)
	}

	// Avoid row-padding mismatches during gl.ReadPixels for arbitrary widths.
	gl.PixelStorei(gl.PACK_ALIGNMENT, 1)

	r := &Renderer{
		width:    width,
		height:   height,
		window:   window,
		programs: make(map[string]trackProgram),
		images:   make(map[string]uint32),
	}

	r.quadVAO, r.quadVBO = createFullscreenQuad()
	r.emptyTex = createSolidTexture(0, 0, 0, 255)

	if r.fboA, err = createFBO(width, height); err != nil {
		r.Close()
		return nil, fmt.Errorf("create fboA: %w", err)
	}
	if r.fboB, err = createFBO(width, height); err != nil {
		r.Close()
		return nil, fmt.Errorf("create fboB: %w", err)
	}
	if r.fboOut, err = createFBO(width, height); err != nil {
		r.Close()
		return nil, fmt.Errorf("create fboOut: %w", err)
	}
	if r.fboPrev, err = createFBO(width, height); err != nil {
		r.Close()
		return nil, fmt.Errorf("create fboPrev: %w", err)
	}
	// Clear feedback buffer so frame 0 starts deterministically black.
	gl.BindFramebuffer(gl.FRAMEBUFFER, r.fboPrev.id)
	gl.ClearColor(0, 0, 0, 1)
	gl.Clear(gl.COLOR_BUFFER_BIT)
	gl.BindFramebuffer(gl.FRAMEBUFFER, 0)

	dissolveProg, err := newDissolveProgram(dissolvePath)
	if err != nil {
		r.Close()
		return nil, err
	}
	r.dissolve = dissolveProg

	for i, tr := range tracks {
		if tr.Shader == "" {
			r.Close()
			return nil, fmt.Errorf("track %d (%q) has empty shader path", i, tr.Title)
		}
		if _, exists := r.programs[tr.Shader]; exists {
			continue
		}
		prog, err := newTrackProgram(tr.Shader)
		if err != nil {
			r.Close()
			return nil, err
		}
		r.programs[tr.Shader] = prog
	}
	for i, tr := range tracks {
		if tr.Image == "" {
			continue
		}
		if _, exists := r.images[tr.Image]; exists {
			continue
		}
		texID, err := loadImageTexture(tr.Image)
		if err != nil {
			r.Close()
			return nil, fmt.Errorf("track %d (%q) load image %q: %w", i, tr.Title, tr.Image, err)
		}
		r.images[tr.Image] = texID
	}

	return r, nil
}

// SetVignette configures the base edge-softening vignette strength (0 = off, 1 = strong).
// When > 0, the effective strength breathes gently over time.
func (r *Renderer) SetVignette(strength float64) {
	if strength < 0 {
		strength = 0
	}
	if strength > 1 {
		strength = 1
	}
	r.vignette = strength
}

// RenderFrame renders the active shader (and next shader + dissolve pass when transitioning)
// and reads the final top-left-oriented RGBA bytes into dstRGBA.
func (r *Renderer) RenderFrame(state timeline.State, timeSec float64, af audio.FrameData, dstRGBA []byte) error {
	if r.closed {
		return fmt.Errorf("renderer is closed")
	}
	needed := r.width * r.height * 4
	if len(dstRGBA) < needed {
		return fmt.Errorf("dstRGBA buffer too small: got %d, want >= %d", len(dstRGBA), needed)
	}

	activeProg, ok := r.programs[state.Active.Shader]
	if !ok {
		return fmt.Errorf("shader program not loaded for %q", state.Active.Shader)
	}

	p1, p2, p3 := evolvingParamsWithConfig(timeSec, state.Active.StartSec, state.Active.Params, af)
	u := Uniforms{
		Resolution: [2]float32{float32(r.width), float32(r.height)},
		Time:       float32(timeSec),
		Bass:       float32(af.Bass),
		Mid:        float32(af.Mid),
		High:       float32(af.High),
		Beat:       float32(af.Beat),
		Param1:     p1,
		Param2:     p2,
		Param3:     p3,
	}

	gl.Viewport(0, 0, int32(r.width), int32(r.height))
	gl.BindVertexArray(r.quadVAO)

	// Pass 1: Render active track shader into FBO A.
	r.renderShaderPass(r.fboA.id, activeProg, u, state.Active.Image)

	// Pass 2: Render incoming track shader into FBO B only during transition windows.
	var (
		texB     = r.fboA.tex
		progress float32
		mode     int32
	)
	feedbackSrc := r.fboA.id
	needFeedback := activeProg.uPrevFrame >= 0
	if state.InTransition && state.Next != nil {
		nextProg, ok := r.programs[state.Next.Shader]
		if !ok {
			return fmt.Errorf("shader program not loaded for %q", state.Next.Shader)
		}
		nu := u
		nu.Param1, nu.Param2, nu.Param3 = evolvingParamsWithConfig(timeSec, state.Next.StartSec, state.Next.Params, af)
		r.renderShaderPass(r.fboB.id, nextProg, nu, state.Next.Image)
		texB = r.fboB.tex
		progress = float32(state.TransitionProgress)
		mode = transitionMode(state.TransitionMode)
		if nextProg.uPrevFrame >= 0 {
			needFeedback = true
			if progress >= 0.5 {
				feedbackSrc = r.fboB.id
			}
		}
	}

	// Update feedback buffer (un-flipped bottom-left origin) for shaders sampling uPrevFrame.
	if needFeedback {
		r.copyFBO(feedbackSrc, r.fboPrev.id)
	}

	// Pass 3: Composite FBO A/B + Y-flip into FBO Out via dissolve.frag.
	gl.BindFramebuffer(gl.FRAMEBUFFER, r.fboOut.id)
	gl.UseProgram(r.dissolve.id)

	gl.ActiveTexture(gl.TEXTURE0)
	gl.BindTexture(gl.TEXTURE_2D, r.fboA.tex)
	if r.dissolve.uTexA >= 0 {
		gl.Uniform1i(r.dissolve.uTexA, 0)
	}

	gl.ActiveTexture(gl.TEXTURE1)
	gl.BindTexture(gl.TEXTURE_2D, texB)
	if r.dissolve.uTexB >= 0 {
		gl.Uniform1i(r.dissolve.uTexB, 1)
	}

	if r.dissolve.uProgress >= 0 {
		gl.Uniform1f(r.dissolve.uProgress, progress)
	}
	if r.dissolve.uMode >= 0 {
		gl.Uniform1i(r.dissolve.uMode, mode)
	}
	if r.dissolve.uVignette >= 0 {
		gl.Uniform1f(r.dissolve.uVignette, evolvingVignette(r.vignette, timeSec))
	}

	gl.DrawArrays(gl.TRIANGLES, 0, 6)

	// Read back top-left-oriented RGBA frame into caller's pooled buffer.
	gl.ReadPixels(0, 0, int32(r.width), int32(r.height), gl.RGBA, gl.UNSIGNED_BYTE, gl.Ptr(dstRGBA))

	return nil
}

// EnablePBO allocates two Pixel Buffer Objects for double-buffered async GPU readback.
func (r *Renderer) EnablePBO() {
	if r.pbos[0] != 0 {
		return
	}
	size := r.width * r.height * 4
	gl.GenBuffers(2, &r.pbos[0])
	for _, pbo := range r.pbos {
		gl.BindBuffer(gl.PIXEL_PACK_BUFFER, pbo)
		gl.BufferData(gl.PIXEL_PACK_BUFFER, size, nil, gl.STREAM_READ)
	}
	gl.BindBuffer(gl.PIXEL_PACK_BUFFER, 0)
	r.pboIdx = 0
	r.pboPrimed = false
}

// RenderFramePBO renders the current frame and starts an async readback into the active PBO.
// When a previous frame's PBO readback is ready (every call after the first), it copies that
// completed frame into dstRGBA and returns hasFrame=true. Call FlushPBO once after the loop
// to retrieve the final buffered frame.
func (r *Renderer) RenderFramePBO(state timeline.State, timeSec float64, af audio.FrameData, dstRGBA []byte) (hasFrame bool, err error) {
	if r.closed {
		return false, fmt.Errorf("renderer is closed")
	}
	if r.pbos[0] == 0 {
		r.EnablePBO()
	}
	frameBytes := r.width * r.height * 4
	if len(dstRGBA) < frameBytes {
		return false, fmt.Errorf("dstRGBA buffer too small: got %d, want >= %d", len(dstRGBA), frameBytes)
	}

	if err := r.renderToOut(state, timeSec, af); err != nil {
		return false, err
	}

	writePBO := r.pbos[r.pboIdx]
	readPBO := r.pbos[1-r.pboIdx]

	// Enqueue async readback of the frame we just rendered into writePBO.
	gl.BindFramebuffer(gl.FRAMEBUFFER, r.fboOut.id)
	gl.BindBuffer(gl.PIXEL_PACK_BUFFER, writePBO)
	gl.ReadPixels(0, 0, int32(r.width), int32(r.height), gl.RGBA, gl.UNSIGNED_BYTE, nil)

	// Read back the previous frame from readPBO if primed.
	if r.pboPrimed {
		gl.BindBuffer(gl.PIXEL_PACK_BUFFER, readPBO)
		ptr := gl.MapBuffer(gl.PIXEL_PACK_BUFFER, gl.READ_ONLY)
		if ptr != nil {
			copy(dstRGBA[:frameBytes], unsafeSlice(ptr, frameBytes))
			gl.UnmapBuffer(gl.PIXEL_PACK_BUFFER)
			hasFrame = true
		}
	}

	gl.BindBuffer(gl.PIXEL_PACK_BUFFER, 0)
	r.pboIdx = 1 - r.pboIdx
	r.pboPrimed = true
	return hasFrame, nil
}

// FlushPBO reads the final frame left in the double-buffered PBO pipeline after the render loop.
func (r *Renderer) FlushPBO(dstRGBA []byte) (hasFrame bool, err error) {
	if r.closed || !r.pboPrimed {
		return false, nil
	}
	frameBytes := r.width * r.height * 4
	if len(dstRGBA) < frameBytes {
		return false, fmt.Errorf("dstRGBA buffer too small: got %d, want >= %d", len(dstRGBA), frameBytes)
	}
	readPBO := r.pbos[1-r.pboIdx]
	gl.BindBuffer(gl.PIXEL_PACK_BUFFER, readPBO)
	ptr := gl.MapBuffer(gl.PIXEL_PACK_BUFFER, gl.READ_ONLY)
	if ptr != nil {
		copy(dstRGBA[:frameBytes], unsafeSlice(ptr, frameBytes))
		gl.UnmapBuffer(gl.PIXEL_PACK_BUFFER)
		hasFrame = true
	}
	gl.BindBuffer(gl.PIXEL_PACK_BUFFER, 0)
	r.pboPrimed = false
	return hasFrame, nil
}

func (r *Renderer) renderToOut(state timeline.State, timeSec float64, af audio.FrameData) error {
	activeProg, ok := r.programs[state.Active.Shader]
	if !ok {
		return fmt.Errorf("shader program not loaded for %q", state.Active.Shader)
	}

	p1, p2, p3 := evolvingParamsWithConfig(timeSec, state.Active.StartSec, state.Active.Params, af)
	u := Uniforms{
		Resolution: [2]float32{float32(r.width), float32(r.height)},
		Time:       float32(timeSec),
		Bass:       float32(af.Bass),
		Mid:        float32(af.Mid),
		High:       float32(af.High),
		Beat:       float32(af.Beat),
		Param1:     p1,
		Param2:     p2,
		Param3:     p3,
	}

	gl.Viewport(0, 0, int32(r.width), int32(r.height))
	gl.BindVertexArray(r.quadVAO)

	// Pass 1: Render active track shader into FBO A.
	r.renderShaderPass(r.fboA.id, activeProg, u, state.Active.Image)

	// Pass 2: Render incoming track shader into FBO B only during transition windows.
	var (
		texB     = r.fboA.tex
		progress float32
		mode     int32
	)
	feedbackSrc := r.fboA.id
	needFeedback := activeProg.uPrevFrame >= 0
	if state.InTransition && state.Next != nil {
		nextProg, ok := r.programs[state.Next.Shader]
		if !ok {
			return fmt.Errorf("shader program not loaded for %q", state.Next.Shader)
		}
		nu := u
		nu.Param1, nu.Param2, nu.Param3 = evolvingParamsWithConfig(timeSec, state.Next.StartSec, state.Next.Params, af)
		r.renderShaderPass(r.fboB.id, nextProg, nu, state.Next.Image)
		texB = r.fboB.tex
		progress = float32(state.TransitionProgress)
		mode = transitionMode(state.TransitionMode)
		if nextProg.uPrevFrame >= 0 {
			needFeedback = true
			if progress >= 0.5 {
				feedbackSrc = r.fboB.id
			}
		}
	}

	// Update feedback buffer (un-flipped bottom-left origin) for shaders sampling uPrevFrame.
	if needFeedback {
		r.copyFBO(feedbackSrc, r.fboPrev.id)
	}

	// Pass 3: Composite FBO A/B + Y-flip into FBO Out via dissolve.frag.
	gl.BindFramebuffer(gl.FRAMEBUFFER, r.fboOut.id)
	gl.UseProgram(r.dissolve.id)

	gl.ActiveTexture(gl.TEXTURE0)
	gl.BindTexture(gl.TEXTURE_2D, r.fboA.tex)
	if r.dissolve.uTexA >= 0 {
		gl.Uniform1i(r.dissolve.uTexA, 0)
	}

	gl.ActiveTexture(gl.TEXTURE1)
	gl.BindTexture(gl.TEXTURE_2D, texB)
	if r.dissolve.uTexB >= 0 {
		gl.Uniform1i(r.dissolve.uTexB, 1)
	}

	if r.dissolve.uProgress >= 0 {
		gl.Uniform1f(r.dissolve.uProgress, progress)
	}
	if r.dissolve.uMode >= 0 {
		gl.Uniform1i(r.dissolve.uMode, mode)
	}
	if r.dissolve.uVignette >= 0 {
		gl.Uniform1f(r.dissolve.uVignette, evolvingVignette(r.vignette, timeSec))
	}

	gl.DrawArrays(gl.TRIANGLES, 0, 6)
	return nil
}

func unsafeSlice(ptr unsafe.Pointer, n int) []byte {
	return unsafe.Slice((*byte)(ptr), n)
}

func (r *Renderer) renderShaderPass(targetFBO uint32, prog trackProgram, u Uniforms, imagePath string) {
	gl.BindFramebuffer(gl.FRAMEBUFFER, targetFBO)
	gl.UseProgram(prog.id)
	if prog.uPrevFrame >= 0 {
		gl.ActiveTexture(gl.TEXTURE2)
		gl.BindTexture(gl.TEXTURE_2D, r.fboPrev.tex)
	}
	hasImage := float32(0.0)
	tex := r.emptyTex
	if imagePath != "" {
		if id, ok := r.images[imagePath]; ok {
			tex = id
			hasImage = 1.0
		}
	}
	if prog.uImage >= 0 {
		gl.ActiveTexture(gl.TEXTURE3)
		gl.BindTexture(gl.TEXTURE_2D, tex)
	}
	if prog.uHasImage >= 0 {
		gl.Uniform1f(prog.uHasImage, hasImage)
	}
	prog.applyUniforms(u)
	gl.DrawArrays(gl.TRIANGLES, 0, 6)
}

func (r *Renderer) copyFBO(srcID, dstID uint32) {
	w, h := int32(r.width), int32(r.height)
	gl.BindFramebuffer(gl.READ_FRAMEBUFFER, srcID)
	gl.BindFramebuffer(gl.DRAW_FRAMEBUFFER, dstID)
	gl.BlitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
	gl.BindFramebuffer(gl.FRAMEBUFFER, 0)
}

// PresentRGBA uploads a top-left-oriented RGBA frame (as returned by RenderFrame +
// overlay compositing) and displays it right-side-up in the preview window.
func (r *Renderer) PresentRGBA(rgba []byte) error {
	if r.closed || r.window == nil {
		return fmt.Errorf("renderer is closed")
	}
	needed := r.width * r.height * 4
	if len(rgba) < needed {
		return fmt.Errorf("rgba buffer too small: got %d, want >= %d", len(rgba), needed)
	}

	if r.displayTex == 0 {
		gl.GenTextures(1, &r.displayTex)
		gl.BindTexture(gl.TEXTURE_2D, r.displayTex)
		gl.PixelStorei(gl.UNPACK_ALIGNMENT, 1)
		gl.TexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, int32(r.width), int32(r.height), 0, gl.RGBA, gl.UNSIGNED_BYTE, gl.Ptr(rgba))
		gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
		gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
		gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
		gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
	} else {
		gl.BindTexture(gl.TEXTURE_2D, r.displayTex)
		gl.PixelStorei(gl.UNPACK_ALIGNMENT, 1)
		gl.TexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, int32(r.width), int32(r.height), gl.RGBA, gl.UNSIGNED_BYTE, gl.Ptr(rgba))
	}

	fbW, fbH := r.window.GetFramebufferSize()
	if fbW <= 0 || fbH <= 0 {
		fbW, fbH = r.width, r.height
	}

	gl.BindFramebuffer(gl.FRAMEBUFFER, 0)
	gl.Viewport(0, 0, int32(fbW), int32(fbH))
	gl.UseProgram(r.dissolve.id)

	gl.ActiveTexture(gl.TEXTURE0)
	gl.BindTexture(gl.TEXTURE_2D, r.displayTex)
	if r.dissolve.uTexA >= 0 {
		gl.Uniform1i(r.dissolve.uTexA, 0)
	}
	gl.ActiveTexture(gl.TEXTURE1)
	gl.BindTexture(gl.TEXTURE_2D, r.displayTex)
	if r.dissolve.uTexB >= 0 {
		gl.Uniform1i(r.dissolve.uTexB, 1)
	}
	if r.dissolve.uProgress >= 0 {
		gl.Uniform1f(r.dissolve.uProgress, 0)
	}
	if r.dissolve.uMode >= 0 {
		gl.Uniform1i(r.dissolve.uMode, modeDissolve)
	}
	if r.dissolve.uVignette >= 0 {
		gl.Uniform1f(r.dissolve.uVignette, 0)
	}

	gl.BindVertexArray(r.quadVAO)
	gl.DrawArrays(gl.TRIANGLES, 0, 6)

	r.window.SwapBuffers()
	glfw.PollEvents()
	return nil
}

// ShouldClose reports whether the preview window has been closed or quit was requested (Esc/Q).
func (r *Renderer) ShouldClose() bool {
	if r.closed || r.window == nil {
		return true
	}
	return r.window.ShouldClose() ||
		r.window.GetKey(glfw.KeyEscape) == glfw.Press ||
		r.window.GetKey(glfw.KeyQ) == glfw.Press
}

// SetWindowTitle updates the GLFW window title bar.
func (r *Renderer) SetWindowTitle(title string) {
	if !r.closed && r.window != nil {
		r.window.SetTitle(title)
	}
}

// SpacePressed reports whether the Space key is currently held down in the preview window.
func (r *Renderer) SpacePressed() bool {
	return !r.closed && r.window != nil && r.window.GetKey(glfw.KeySpace) == glfw.Press
}

// LeftPressed reports whether the Left Arrow key is currently held down in the preview window.
func (r *Renderer) LeftPressed() bool {
	return !r.closed && r.window != nil && r.window.GetKey(glfw.KeyLeft) == glfw.Press
}

// RightPressed reports whether the Right Arrow key is currently held down in the preview window.
func (r *Renderer) RightPressed() bool {
	return !r.closed && r.window != nil && r.window.GetKey(glfw.KeyRight) == glfw.Press
}

// PollEvents processes pending GLFW window events.
func (r *Renderer) PollEvents() {
	if !r.closed && r.window != nil {
		glfw.PollEvents()
	}
}

// Close releases OpenGL resources and terminates GLFW. Safe to call multiple times.
func (r *Renderer) Close() {
	if r.closed {
		return
	}
	r.closed = true

	if r.window != nil {
		r.window.MakeContextCurrent()
	}

	for _, prog := range r.programs {
		if prog.id != 0 {
			gl.DeleteProgram(prog.id)
		}
	}
	r.programs = nil

	for _, texID := range r.images {
		if texID != 0 {
			id := texID
			gl.DeleteTextures(1, &id)
		}
	}
	r.images = nil
	if r.emptyTex != 0 {
		gl.DeleteTextures(1, &r.emptyTex)
		r.emptyTex = 0
	}
	if r.displayTex != 0 {
		gl.DeleteTextures(1, &r.displayTex)
		r.displayTex = 0
	}

	if r.dissolve.id != 0 {
		gl.DeleteProgram(r.dissolve.id)
		r.dissolve.id = 0
	}

	if r.pbos[0] != 0 {
		gl.DeleteBuffers(2, &r.pbos[0])
		r.pbos = [2]uint32{}
	}

	deleteFBO(&r.fboA)
	deleteFBO(&r.fboB)
	deleteFBO(&r.fboOut)
	deleteFBO(&r.fboPrev)

	if r.quadVBO != 0 {
		gl.DeleteBuffers(1, &r.quadVBO)
		r.quadVBO = 0
	}
	if r.quadVAO != 0 {
		gl.DeleteVertexArrays(1, &r.quadVAO)
		r.quadVAO = 0
	}

	if r.window != nil {
		r.window.Destroy()
		r.window = nil
	}
	glfw.Terminate()
}

func createFullscreenQuad() (vao, vbo uint32) {
	vertices := []float32{
		-1, -1,
		1, -1,
		1, 1,
		-1, -1,
		1, 1,
		-1, 1,
	}

	gl.GenVertexArrays(1, &vao)
	gl.GenBuffers(1, &vbo)

	gl.BindVertexArray(vao)
	gl.BindBuffer(gl.ARRAY_BUFFER, vbo)
	gl.BufferData(gl.ARRAY_BUFFER, len(vertices)*4, gl.Ptr(vertices), gl.STATIC_DRAW)

	gl.EnableVertexAttribArray(0)
	gl.VertexAttribPointerWithOffset(0, 2, gl.FLOAT, false, 2*4, 0)

	gl.BindBuffer(gl.ARRAY_BUFFER, 0)
	gl.BindVertexArray(0)
	return vao, vbo
}

func createFBO(width, height int) (fbo, error) {
	var f fbo
	gl.GenFramebuffers(1, &f.id)
	gl.BindFramebuffer(gl.FRAMEBUFFER, f.id)

	gl.GenTextures(1, &f.tex)
	gl.BindTexture(gl.TEXTURE_2D, f.tex)
	gl.TexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, int32(width), int32(height), 0, gl.RGBA, gl.UNSIGNED_BYTE, nil)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

	gl.FramebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, f.tex, 0)

	status := gl.CheckFramebufferStatus(gl.FRAMEBUFFER)
	gl.BindFramebuffer(gl.FRAMEBUFFER, 0)
	if status != gl.FRAMEBUFFER_COMPLETE {
		deleteFBO(&f)
		return fbo{}, fmt.Errorf("framebuffer incomplete: status=0x%x", status)
	}
	return f, nil
}

func deleteFBO(f *fbo) {
	if f.tex != 0 {
		gl.DeleteTextures(1, &f.tex)
		f.tex = 0
	}
	if f.id != 0 {
		gl.DeleteFramebuffers(1, &f.id)
		f.id = 0
	}
}

func createSolidTexture(r, g, b, a uint8) uint32 {
	pix := []uint8{r, g, b, a}
	var tex uint32
	gl.GenTextures(1, &tex)
	gl.BindTexture(gl.TEXTURE_2D, tex)
	gl.TexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, gl.Ptr(pix))
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
	return tex
}

func loadImageTexture(path string) (uint32, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()

	src, _, err := image.Decode(f)
	if err != nil {
		return 0, err
	}
	bounds := src.Bounds()
	w, h := bounds.Dx(), bounds.Dy()
	if w <= 0 || h <= 0 {
		return 0, fmt.Errorf("empty image dimensions %dx%d", w, h)
	}

	rgba := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(rgba, rgba.Bounds(), src, bounds.Min, draw.Src)

	// Flip rows vertically so OpenGL bottom-left UV origin (vUV.y = 1) matches image top.
	stride := w * 4
	flipped := make([]uint8, len(rgba.Pix))
	for y := 0; y < h; y++ {
		srcOff := (h - 1 - y) * rgba.Stride
		dstOff := y * stride
		copy(flipped[dstOff:dstOff+stride], rgba.Pix[srcOff:srcOff+stride])
	}

	var tex uint32
	gl.GenTextures(1, &tex)
	gl.BindTexture(gl.TEXTURE_2D, tex)
	gl.PixelStorei(gl.UNPACK_ALIGNMENT, 1)
	gl.TexImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, int32(w), int32(h), 0, gl.RGBA, gl.UNSIGNED_BYTE, gl.Ptr(flipped))
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
	gl.TexParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
	return tex, nil
}
