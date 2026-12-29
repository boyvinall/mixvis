#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Lissajous X harmonic ratio (2..5)
uniform float uParam2; // Polar ring radius
uniform float uParam3; // Phosphor hue shift (green <-> cyan)

const float TAU = 6.28318530718;

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 colCool = vec3(0.10, 1.00, 0.52);
    vec3 colMid  = vec3(0.15, 0.88, 1.00);
    vec3 colWarm = vec3(1.00, 0.64, 0.14);
    vec3 traceCol = uParam3 < 0.5
        ? mix(colCool, colMid, uParam3 * 2.0)
        : mix(colMid, colWarm, (uParam3 - 0.5) * 2.0);
    vec3 ringCol = uParam3 < 0.5
        ? mix(vec3(0.22, 0.92, 0.78), vec3(0.45, 0.62, 1.00), uParam3 * 2.0)
        : mix(vec3(0.45, 0.62, 1.00), vec3(1.00, 0.36, 0.24), (uParam3 - 0.5) * 2.0);

    // Subtle phosphor CRT background grid.
    vec3 col = vec3(0.01, 0.02, 0.025);
    vec2 grid = abs(fract(p * 4.0 - 0.5) - 0.5) / 0.5;
    float gLine = smoothstep(0.95, 1.0, max(grid.x, grid.y));
    col += traceCol * 0.16 * gLine * 0.45;

    // Lissajous vector trace filling the widescreen frame organically (no cramped square box).
    float minDist = 10.0;
    float fx = mix(2.0, 5.0, uParam1);
    float fy = 2.0;
    float phase = uTime * 0.75 + uMid * 0.55;
    float ampX = 1.15 + 0.10 * uBass;
    float ampY = 0.68 + 0.06 * uBass;
    for (int i = 0; i < 128; i++) {
        float t = float(i) / 128.0 * TAU;
        // Mild radial pinch softens rectangular corners into an organic CRT envelope.
        vec2 raw = vec2(sin(t * fx + phase), sin(t * fy - uTime * 0.45));
        float env = 1.0 / (1.0 + 0.22 * dot(raw, raw));
        vec2 pt = raw * env * vec2(ampX * 1.18, ampY * 1.18);
        minDist = min(minDist, length(p - pt));
    }
    float trace = exp(-minDist * (34.0 - 6.0 * uBeat)) + 0.004 / (minDist + 0.005);
    col += traceCol * trace * (0.55 + 0.25 * uBeat);

    // Polar harmonic spectrum ring.
    float r = length(p);
    float ang = atan(p.y, p.x);
    float wave = mix(0.28, 0.78, uParam2)
        + 0.08 * uBass * sin(ang * 4.0 + uTime * 2.0)
        + 0.07 * uMid * sin(ang * 10.0 - uTime * 3.1)
        + 0.05 * uHigh * sin(ang * 22.0 + uTime * 4.7);
    float ringD = abs(r - wave);
    float ring = exp(-ringD * 42.0) + 0.003 / (ringD + 0.005);
    col += ringCol * ring * (0.42 + 0.30 * uMid);

    // CRT scanlines and vignette.
    float scan = 0.92 + 0.08 * sin(vUV.y * uResolution.y * 1.5);
    col *= scan;
    col = col / (1.0 + col * 0.45);
    col *= clamp(1.16 - 0.34 * dot(p, p), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
