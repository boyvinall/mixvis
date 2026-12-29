#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Symmetry fold count (6..12)
uniform float uParam2; // Fractal zoom factor
uniform float uParam3; // Palette phase offset

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.10, 0.72, 0.98);
    vec3 coolB = vec3(0.12, 0.98, 0.65);
    vec3 midA  = vec3(0.88, 0.18, 0.92);
    vec3 midB  = vec3(0.18, 0.78, 1.00);
    vec3 warmA = vec3(1.00, 0.58, 0.10);
    vec3 warmB = vec3(1.00, 0.16, 0.32);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(TAU * t));
}

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Slow overall rotation and bass zoom pulse.
    p *= rot(uTime * 0.14);
    p *= 1.0 - 0.14 * uBass;

    // Kaleidoscope mirror folding.
    float segments = floor(mix(6.0, 12.0, uParam1) + 0.5);
    float a = atan(p.y, p.x);
    float r = length(p);
    float seg = TAU / segments;
    a = mod(a, seg);
    a = abs(a - seg * 0.5);
    vec2 kp = vec2(cos(a), sin(a)) * r;

    vec3 col = vec3(0.015, 0.012, 0.035);
    vec2 z = kp;
    for (float i = 0.0; i < 4.0; i++) {
        z = fract(z * (1.28 + 0.34 * uParam2 + 0.12 * uMid)) - 0.5;
        z *= rot(uTime * 0.18 + i * 0.65);

        float d = length(z) * exp(-r * 0.9);
        vec3 c = palette(r * 0.6 + i * 0.25 + uTime * 0.12 + 0.15 * uMid, uParam3);

        d = sin(d * (10.0 + 4.0 * uBass) - uTime * (1.6 + 0.4 * i)) / 10.0;
        d = abs(d);
        float glow = (0.012 + 0.008 * uBeat) / (d + 0.012);
        col += c * glow * (0.28 + 0.18 * uHigh);
    }

    // Crisp symmetry ribs.
    float rib = exp(-abs(sin(a * segments * 0.5)) * (26.0 - 8.0 * uHigh));
    col += palette(r + uTime * 0.2, uParam3) * rib * (0.25 + 0.45 * uBeat) * exp(-r * 0.6);

    // Subtle vignette and soft tonemap.
    col = col / (1.0 + col * 0.45);
    col *= clamp(1.18 - 0.35 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
