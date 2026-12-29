#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Domain warp intensity
uniform float uParam2; // Flow drift speed
uniform float uParam3; // Marble palette shift

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = m * p * 2.02;
        a *= 0.5;
    }
    return v;
}

vec3 palette(float t) {
    vec3 a = vec3(0.42, 0.42, 0.50);
    vec3 b = vec3(0.48, 0.46, 0.46);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.18, 0.46, 0.78);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = (vUV * 2.0 - 1.0);
    p.x *= uResolution.x / max(uResolution.y, 1.0);
    p *= 1.65;

    float speed = mix(0.08, 0.24, uParam2);
    float t = uTime * speed;
    float warp = mix(1.4, 3.2, uParam1) + 0.35 * uBass;

    // Two-stage Inigo Quilez domain warping: f(p + f(p + f(p))).
    vec2 q = vec2(
        fbm(p + vec2(0.0, 0.0) + t),
        fbm(p + vec2(5.2, 1.3) - t * 0.8)
    );
    vec2 r = vec2(
        fbm(p + warp * q + vec2(1.7, 9.2) + t * 0.65),
        fbm(p + warp * q + vec2(8.3, 2.8) - t * 0.55)
    );
    float f = fbm(p + warp * r);

    vec3 c1 = palette(uParam3 * 0.5 + f * 1.1 + length(q) * 0.28 + t * 0.5);
    vec3 c2 = palette(uParam3 * 0.5 + 0.45 + length(r) * 0.65 - t * 0.4);
    vec3 col = mix(vec3(0.03, 0.04, 0.08), c1, clamp(f * f * 2.2, 0.0, 1.0));
    col = mix(col, c2, clamp(length(q) * 0.55, 0.0, 0.85));

    // Iridescent oil-film highlights along fine ridges.
    float ridge = smoothstep(0.58, 0.92, sin((f + length(r)) * 10.0 - uTime * 0.4));
    col += mix(vec3(0.85, 0.95, 1.0), c2, 0.5) * ridge * (0.14 + 0.28 * uMid + 0.16 * uHigh);

    col = col / (1.0 + col * 0.38);
    col *= clamp(1.14 - 0.18 * dot(vUV * 2.0 - 1.0, vUV * 2.0 - 1.0), 0.38, 1.0);
    FragColor = vec4(col, 1.0);
}
