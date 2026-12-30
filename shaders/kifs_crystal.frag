#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Mirror fold angle
uniform float uParam2; // Rotation speed
uniform float uParam3; // Prismatic dispersion shift

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.08, 0.82, 1.00);
    vec3 coolB = vec3(0.12, 0.98, 0.66);
    vec3 midA  = vec3(0.92, 0.20, 0.90);
    vec3 midB  = vec3(0.22, 0.82, 1.00);
    vec3 warmA = vec3(1.00, 0.62, 0.12);
    vec3 warmB = vec3(1.00, 0.18, 0.34);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(TAU * t));
}

// Volumetric raymarched kaleidoscopic crystal (classic folded space + crisp glowing edges).
vec2 kifsField(vec3 p) {
    // Keep uTime multipliers constant so uParam2 drift never whip-spins at large uTime.
    float angle = mix(0.35, 1.05, uParam1) + 0.14 * sin(uTime * 0.35);
    float orbit = 1e6;

    for (int i = 0; i < 4; i++) {
        p = abs(p) - vec3(0.55 + 0.04 * uBass, 0.42, 0.38 + 0.03 * uMid);
        p.xy *= rot(angle + uTime * 0.06 + uParam2 * 0.45);
        p.xz *= rot(angle * 0.75 - uTime * 0.05 - uParam2 * 0.35);
        orbit = min(orbit, length(p.xy));
    }

    // Distance to crisp thin crystal planes / bars.
    float d = min(
        length(p.xy) - 0.042,
        min(length(p.yz) - 0.042, length(p.xz) - 0.042)
    );
    return vec2(max(d, 0.004), orbit);
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 ro = vec3(0.0, 0.0, -3.1 + 0.3 * sin(uTime * 0.35));
    vec3 rd = normalize(vec3(uv, 1.25));

    float t = 0.0;
    vec3 accum = vec3(0.0);

    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        p.xz *= rot(uTime * 0.22);
        p.xy *= rot(uTime * 0.13);

        vec2 res = kifsField(p);
        float d = res.x;
        // Tight inverse-distance glow keeps crystal facets crisp instead of hazy.
        float glow = 0.0024 / (d * d + 0.00055);
        vec3 tint = palette(res.y * 0.65 + float(i) * 0.02 + uTime * 0.07, uParam3);
        accum += tint * glow * 0.018;

        t += max(d * 0.55, 0.025);
        if (t > 6.5) break;
    }

    accum *= 0.85 + 0.22 * uBass + 0.20 * uBeat;

    // Crisp prismatic center flare.
    float star = exp(-abs(uv.x) * 28.0) * exp(-abs(uv.y) * 5.0)
               + exp(-abs(uv.y) * 28.0) * exp(-abs(uv.x) * 5.0);
    accum += palette(0.5, uParam3) * star * (0.14 + 0.26 * uHigh);

    vec3 col = vec3(0.010, 0.008, 0.024) + accum;
    col = col / (1.0 + col * 0.35);
    col *= clamp(1.12 - 0.22 * dot(uv, uv), 0.20, 1.0);
    FragColor = vec4(col, 1.0);
}
