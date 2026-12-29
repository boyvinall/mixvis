# Shaders Guidance (`shaders/AGENTS.md`)

When adding, modifying, or removing any built-in track shader (`shaders/*.frag`, excluding `dissolve.frag`):

1. **Update [README.md](README.md):**
   - Keep the **Evolving Parameters by Shader** table in sync with each shader's pool (`Energetic` or `Calm`), `uParam1`–`uParam3` descriptions, and preview image link (`![name](previews/name.jpg)`).
2. **Generate/regenerate preview images (`shaders/previews/<name>.jpg`):**
   - Render a static `320x200` JPEG preview using the repository's `internal/renderer` package (vignette disabled, representative synthetic audio levels, and warm-up frames for feedback shaders using `uPrevFrame`).
   - On macOS, run the OpenGL render command outside the sandbox (`BypassSandbox: true`).
   - Visually inspect new or updated previews to ensure they are properly oriented, well-lit, and representative (pick a clearer `uTime` if a raymarched camera happens to sit against a wall).
   - Remove preview JPEGs for any deleted shaders and remove any temporary generator script once done.
3. **Keep binary embedding and defaults in sync:**
   - All `shaders/*.frag` files are embedded automatically via `//go:embed *.frag` in `shaders/embed.go` (preview JPEGs are intentionally excluded).
   - Register new shaders in `DefaultEnergeticShaders` or `DefaultCalmShaders` in `internal/config/config.go` and in `TestLoadFragmentSourceEmbedded` in `internal/renderer/shaders_test.go`.
