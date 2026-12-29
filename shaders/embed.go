// Package shaders embeds the built-in GLSL fragment shaders into the binary.
package shaders

import "embed"

// FS contains all built-in GLSL fragment shaders (*.frag).
//
//go:embed *.frag
var FS embed.FS
