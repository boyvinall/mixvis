#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Column density
uniform float uParam2; // Rain fall speed
uniform float uParam3; // Glyph tint (matrix green <-> cyan/magenta)

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// Procedural block-glyph shape inside a cell.
float glyph(vec2 uv, float seed) {
    vec2 g = floor(uv * vec2(4.0, 5.0));
    float on = step(0.42, hash21(g + floor(seed * 17.0)));
    float pad = step(0.12, uv.x) * step(uv.x, 0.88) * step(0.1, uv.y) * step(uv.y, 0.9);
    float sub = step(0.15, fract(uv.x * 4.0)) * step(0.15, fract(uv.y * 5.0));
    return on * pad * sub;
}

void main() {
    float cols = mix(24.0, 48.0, uParam1);
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 gridSize = vec2(cols, cols / aspect);

    vec2 gv = vUV * gridSize;
    vec2 id = floor(gv);
    vec2 f = fract(gv);

    float colSeed = hash21(vec2(id.x, 1.7));
    float speed = mix(3.5, 9.5, uParam2) * (0.55 + colSeed * 0.95) * (0.85 + 0.35 * uBass);
    float dropPos = mod(gridSize.y - id.y + uTime * speed + colSeed * 40.0, gridSize.y + 8.0);
    float trailLen = 8.0 + colSeed * 12.0 + 4.0 * uMid;
    float trail = clamp(1.0 - dropPos / trailLen, 0.0, 1.0);
    trail = pow(trail, 1.8);

    float head = smoothstep(1.2, 0.0, dropPos);
    float flickerSeed = hash21(id + floor(uTime * 6.0 + colSeed * 10.0));
    float ch = glyph(f, flickerSeed);

    vec3 greenCol = vec3(0.08, 0.95, 0.36);
    vec3 cyberCol = vec3(0.12, 0.82, 1.0);
    vec3 magCol   = vec3(0.95, 0.18, 0.78);
    vec3 baseTint = mix(greenCol, mix(cyberCol, magCol, max(0.0, uParam3 * 2.0 - 1.0)), min(1.0, uParam3 * 2.0));

    vec3 col = vec3(0.01, 0.02, 0.015);
    col += baseTint * ch * trail * (0.85 + 0.45 * uMid);
    col += mix(baseTint, vec3(0.95, 1.0, 0.98), 0.78) * ch * head * (1.2 + 0.6 * uBeat);

    // Subtle vertical phosphor glow behind bright rain heads.
    col += baseTint * head * 0.18 * (0.6 + 0.6 * uHigh);
    col = col / (1.0 + col * 0.35);
    FragColor = vec4(col, 1.0);
}
