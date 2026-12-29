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

vec3 palette(float t) {
    vec3 a = vec3(0.52, 0.46, 0.58);
    vec3 b = vec3(0.50, 0.48, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.10, 0.36, 0.72);
    return a + b * cos(TAU * (c * t + d));
}

// Volumetric raymarched kaleidoscopic crystal (classic folded space + thin glowing edges).
vec2 kifsField(vec3 p) {
    float spin = mix(0.25, 0.85, uParam2);
    float angle = mix(0.35, 1.05, uParam1) + 0.14 * sin(uTime * 0.35);
    float orbit = 1e6;

    for (int i = 0; i < 4; i++) {
        p = abs(p) - vec3(0.55 + 0.08 * uBass, 0.42, 0.38 + 0.06 * uMid);
        p.xy *= rot(angle + uTime * 0.11 * spin);
        p.xz *= rot(angle * 0.75 - uTime * 0.09 * spin);
        orbit = min(orbit, length(p.xy));
    }

    // Distance to crisp thin crystal planes / bars.
    float d = min(
        length(p.xy) - 0.06,
        min(length(p.yz) - 0.06, length(p.xz) - 0.06)
    );
    return vec2(max(d, 0.02), orbit);
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 ro = vec3(0.0, 0.0, -3.1 + 0.3 * sin(uTime * 0.35));
    vec3 rd = normalize(vec3(uv, 1.25));

    float t = 0.0;
    vec3 accum = vec3(0.0);

    for (int i = 0; i < 40; i++) {
        vec3 p = ro + rd * t;
        p.xz *= rot(uTime * 0.22);
        p.xy *= rot(uTime * 0.13);

        vec2 res = kifsField(p);
        float d = res.x;
        // Soft inverse-distance volumetric glow accumulates along ray.
        float glow = 0.008 / (d * d + 0.006);
        vec3 tint = palette(uParam3 + res.y * 0.65 + float(i) * 0.025 + uTime * 0.07);
        accum += tint * glow * 0.045;

        t += max(d * 0.65, 0.08);
        if (t > 6.5) break;
    }

    accum *= 0.75 + 0.45 * uBass + 0.45 * uBeat;

    // Crisp prismatic center flare.
    float star = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 5.0)
               + exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 5.0);
    accum += palette(uParam3 + 0.5) * star * (0.14 + 0.32 * uHigh);

    vec3 col = vec3(0.012, 0.010, 0.028) + accum;
    col = col / (1.0 + col * 0.52);
    col *= clamp(1.12 - 0.22 * dot(uv, uv), 0.20, 1.0);
    FragColor = vec4(col, 1.0);
}
