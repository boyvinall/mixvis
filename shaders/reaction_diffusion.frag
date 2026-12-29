#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1; // Reaction diffusion laplacian spread
uniform float     uParam2; // Advection swirl speed
uniform float     uParam3; // Organic color tint shift
uniform sampler2D uPrevFrame;

vec3 palette(float t) {
    vec3 a = vec3(0.38, 0.42, 0.55);
    vec3 b = vec3(0.46, 0.44, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.22, 0.52, 0.78);
    return a + b * cos(6.2831853 * (c * t + d));
}

void main() {
    vec2 px = (1.2 + 1.8 * uParam1) / max(uResolution, vec2(1.0));
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Gentle curl-like advection so patterns grow and drift like ink in water.
    float swirl = (0.0012 + 0.0022 * uParam2) * (0.6 + 0.8 * uMid);
    vec2 flow = vec2(
        sin(vUV.y * 9.0 + uTime * 0.5),
        cos(vUV.x * 9.0 - uTime * 0.4)
    ) * swirl;
    vec2 uv = clamp(vUV + flow, 0.002, 0.998);

    // Multi-tap neighborhood blur vs sharp center (Turing-like sharpening feedback).
    vec3 c  = texture(uPrevFrame, uv).rgb;
    vec3 n  = texture(uPrevFrame, uv + vec2(0.0, px.y)).rgb;
    vec3 s  = texture(uPrevFrame, uv - vec2(0.0, px.y)).rgb;
    vec3 e  = texture(uPrevFrame, uv + vec2(px.x, 0.0)).rgb;
    vec3 w  = texture(uPrevFrame, uv - vec2(px.x, 0.0)).rgb;
    vec3 avg = (n + s + e + w) * 0.25;

    // Difference-of-Gaussians style reaction amplification.
    vec3 lap = c - avg;
    vec3 reacted = c + lap * (0.42 + 0.22 * uBass) - (c - 0.12) * 0.018;

    // Smoothly inject soft audio-reactive "chemical" ripples.
    vec2 seedPos = vec2(sin(uTime * 0.47), cos(uTime * 0.31)) * 0.52;
    float d = length(p - seedPos);
    float drop = exp(-d * 10.0) * (0.08 + 0.22 * uBeat);
    float ring = exp(-abs(length(p) - (0.35 + 0.18 * uBass)) * 22.0) * (0.06 + 0.10 * uHigh);

    vec3 inject = palette(uTime * 0.09 + uParam3 + d * 0.4) * (drop + ring);
    vec3 col = clamp(reacted + inject, 0.0, 1.0);

    // Gentle vignette keeps edges tidy and prevents runaway saturation.
    col *= clamp(1.06 - 0.14 * dot(p, p), 0.72, 1.0);
    FragColor = vec4(col, 1.0);
}
