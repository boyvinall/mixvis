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

    // Subtle phosphor CRT background grid.
    vec3 col = vec3(0.01, 0.025, 0.028);
    vec2 grid = abs(fract(p * 4.0 - 0.5) - 0.5) / 0.5;
    float gLine = smoothstep(0.95, 1.0, max(grid.x, grid.y));
    col += vec3(0.03, 0.16, 0.18) * gLine * 0.45;

    // Lissajous vector trace.
    float minDist = 10.0;
    float fx = mix(2.0, 5.0, uParam1);
    float fy = 2.0;
    float phase = uTime * 0.9 + uMid * 1.4;
    float amp = 0.62 + 0.18 * uBass;
    for (int i = 0; i < 64; i++) {
        float t = float(i) / 64.0 * TAU;
        vec2 pt = vec2(
            sin(t * fx + phase) * amp,
            sin(t * fy - uTime * 0.55) * (amp * 0.78)
        );
        minDist = min(minDist, length(p - pt));
    }
    float trace = exp(-minDist * (34.0 - 10.0 * uBeat)) + 0.004 / (minDist + 0.005);
    col += mix(vec3(0.10, 1.0, 0.58), vec3(0.25, 0.85, 1.0), uParam3) * trace * (0.48 + 0.42 * uBeat);

    // Polar harmonic spectrum ring.
    float r = length(p);
    float ang = atan(p.y, p.x);
    float wave = (0.42 + 0.26 * uParam2)
        + 0.12 * uBass * sin(ang * 4.0 + uTime * 2.0)
        + 0.09 * uMid * sin(ang * 10.0 - uTime * 3.1)
        + 0.06 * uHigh * sin(ang * 22.0 + uTime * 4.7);
    float ringD = abs(r - wave);
    float ring = exp(-ringD * 42.0) + 0.003 / (ringD + 0.005);
    col += vec3(0.25, 0.85, 1.0) * ring * (0.38 + 0.45 * uMid);

    // CRT scanlines and vignette.
    float scan = 0.92 + 0.08 * sin(vUV.y * uResolution.y * 1.5);
    col *= scan;
    col = col / (1.0 + col * 0.45);
    col *= clamp(1.16 - 0.34 * dot(p, p), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
