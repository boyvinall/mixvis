#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Gyroid spatial scale / density
uniform float uParam2; // Lattice wall thickness
uniform float uParam3; // Palette shift (cyan <-> magenta/gold)

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.40, 0.58);
    vec3 b = vec3(0.48, 0.44, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.08, 0.38, 0.72);
    return a + b * cos(6.2831853 * (c * t + d));
}

float map(vec3 p) {
    float scale = 1.65 + 0.95 * uParam1 + 0.35 * uBass;
    vec3 pp = p * scale;
    float g = dot(sin(pp), cos(pp.zxy)) / scale;
    float thick = 0.055 + 0.055 * uParam2 + 0.025 * uBeat;
    return abs(g) - thick;
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.004, 0.0);
    return normalize(vec3(
        map(p + e.xyy) - map(p - e.xyy),
        map(p + e.yxy) - map(p - e.yxy),
        map(p + e.yyx) - map(p - e.yyx)
    ));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 ro = vec3(sin(uTime * 0.25) * 0.4, cos(uTime * 0.21) * 0.4, uTime * (1.2 + 0.5 * uBass));
    vec3 rd = normalize(vec3(uv, 1.35));
    rd.xy *= rot(uTime * 0.14 + 0.2 * uMid);

    float t = 0.0;
    float hit = -1.0;
    float glow = 0.0;
    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        float d = map(p);
        glow += exp(-abs(d) * 9.0) * 0.022;
        if (d < 0.003) {
            hit = t;
            break;
        }
        t += max(d * 0.8, 0.025);
        if (t > 14.0) break;
    }

    vec3 fogCol = vec3(0.015, 0.012, 0.045);
    vec3 glowCol = palette(uTime * 0.1 + uParam3);
    vec3 col = fogCol + glowCol * glow * (0.45 + 0.55 * uBeat);

    if (hit > 0.0) {
        vec3 p = ro + rd * hit;
        vec3 n = calcNormal(p);
        vec3 l = normalize(vec3(0.6, 0.8, -0.5));
        float diff = max(dot(n, l), 0.0);
        float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
        vec3 surfCol = palette(hit * 0.12 + p.z * 0.08 + uParam3 + 0.15 * uMid);
        vec3 surf = surfCol * (0.22 + 0.78 * diff) + mix(vec3(0.2, 0.9, 1.0), vec3(1.0, 0.3, 0.75), uParam3) * rim * (0.65 + 0.55 * uHigh);
        float fog = exp(-hit * 0.22);
        col = mix(fogCol, surf, fog) + glowCol * glow * 0.28;
    }

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.30 * dot(uv, uv), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
