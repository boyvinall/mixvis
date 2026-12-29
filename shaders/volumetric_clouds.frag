#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Cloud billow scale
uniform float uParam2; // Drift speed multiplier
uniform float uParam3; // Internal glow palette (warm amber <-> violet/cyan)

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = m * p * 2.04 + vec2(2.3, 5.1);
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float scale = 1.4 + 1.2 * uParam1;
    float speed = 0.08 + 0.14 * uParam2;
    vec3 col = mix(vec3(0.025, 0.012, 0.055), vec3(0.06, 0.02, 0.10), smoothstep(-1.0, 1.0, p.y));

    vec3 glowA = mix(vec3(1.0, 0.42, 0.16), vec3(0.20, 0.78, 1.0), uParam3);
    vec3 glowB = mix(vec3(0.82, 0.18, 0.58), vec3(0.68, 0.22, 1.0), uParam3);

    // Three parallax cloud strata lit softly from within.
    for (float i = 0.0; i < 3.0; i++) {
        float layer = i + 1.0;
        vec2 uv = p * (scale * (0.75 + 0.35 * layer)) + vec2(uTime * speed * layer, -uTime * speed * 0.4 * layer);
        float d = fbm(uv + vec2(i * 3.7, i * 1.9));
        float density = smoothstep(0.32, 0.84, d);

        // Offset sample toward light source for soft volumetric scattering.
        float lit = smoothstep(0.25, 0.90, fbm(uv + vec2(0.28, 0.22)));
        float scatter = clamp(density - lit * 0.45 + 0.35, 0.0, 1.0);

        vec3 layerCol = mix(glowB, glowA, scatter);
        float pulse = 0.28 + 0.22 * uMid + 0.24 * uBeat * (1.0 - i * 0.25);
        col = mix(col, col + layerCol * pulse, density * (0.55 - 0.1 * i));
    }

    // Distant warm/violet core bloom.
    float core = exp(-length(p) * 1.8) * (0.18 + 0.26 * uBass);
    col += mix(glowA, glowB, 0.5) * core;

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.28 * dot(p, p), 0.2, 1.0);
    FragColor = vec4(col, 1.0);
}
