#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Ring spatial frequency
uniform float uParam2; // Emitter orbit spread
uniform float uParam3; // Palette phase offset

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.40, 0.60);
    vec3 b = vec3(0.45, 0.45, 0.40);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.10, 0.35, 0.65);
    return a + b * cos(6.28318 * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float t = uTime * 0.55;
    vec3 col = vec3(0.02, 0.02, 0.05);

    for (float i = 0.0; i < 4.0; i++) {
        vec2 q = p + vec2(sin(t * 0.7 + i * 2.1), cos(t * 0.5 + i * 1.7)) * (0.12 + 0.62 * uParam2 + 0.12 * uMid);
        float d = length(q);
        float rings = sin(d * (10.0 + 10.0 * uParam1 + 4.0 * uBass) - uTime * (2.6 + i * 0.4) + uMid * 2.0);
        float glow = (0.045 + 0.03 * uBeat) / (abs(rings) + 0.06);
        float falloff = exp(-d * (1.25 - 0.35 * uHigh));
        col += palette(d * 0.45 + i * 0.22 + uTime * 0.12 + uParam3 * 0.5) * glow * falloff * 0.38;
    }

    // Center beat pulse core.
    float core = exp(-length(p) * 3.8) * (0.25 + 0.65 * uBeat);
    col += vec3(0.35, 0.85, 1.0) * core;

    // Subtle vignette.
    col *= clamp(1.15 - 0.32 * dot(p, p), 0.15, 1.0);
    FragColor = vec4(col, 1.0);
}
