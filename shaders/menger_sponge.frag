#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Camera forward speed
uniform float uParam2; // Lattice warp / twist
uniform float uParam3; // Accent palette shift

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.42, 0.54);
    vec3 b = vec3(0.52, 0.48, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.06, 0.34, 0.68);
    return a + b * cos(TAU * (c * t + d));
}

// Infinite Menger-inspired carved cross corridor.
vec2 mapMenger(vec3 p, float rayT) {
    // Twist by local ray distance (not world p.z, which grows with uTime and causes hyperspin).
    float twist = mix(0.0, 0.14, uParam2) * sin(uTime * 0.25);
    p.xy *= rot(rayT * twist);

    vec3 q = mod(p + 1.5, 3.0) - 1.5;
    float d = max(abs(q.x), max(abs(q.y), abs(q.z))) - 1.5;

    float s = 1.0;
    float trap = 1e6;
    for (int i = 0; i < 3; i++) {
        vec3 a = mod(q * s, 2.0) - 1.0;
        s *= 3.0;
        vec3 r = abs(1.0 - 3.0 * abs(a));
        trap = min(trap, min(r.x, min(r.y, r.z)));
        float da = max(r.x, r.y);
        float db = max(r.y, r.z);
        float dc = max(r.z, r.x);
        float c = (min(da, min(db, dc)) - 1.0) / s;
        d = max(d, c);
    }
    return vec2(d, trap);
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    // Keep uTime multiplier constant so uParam1 drift never whip-pans at large uTime.
    vec3 ro = vec3(0.0, 0.0, uTime * 0.85 + uParam1 * 0.7);
    vec3 rd = normalize(vec3(uv, 1.35));
    rd.xy *= rot(uTime * 0.14);
    rd.xz *= rot(0.16 * sin(uTime * 0.27));

    float t = 0.05;
    float glow = 0.0;
    float minTrap = 1e6;
    bool hit = false;

    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        vec2 res = mapMenger(p, t);
        float d = res.x;
        minTrap = min(minTrap, res.y);
        glow += exp(-abs(d) * 28.0) * 0.042;
        if (d < 0.004) {
            hit = true;
            break;
        }
        t += max(d * 0.85, 0.015);
        if (t > 12.0) break;
    }

    float depth = clamp(t / 12.0, 0.0, 1.0);
    vec3 col = vec3(0.014, 0.012, 0.032);
    vec3 edgeCol = palette(uParam3 * 0.5 + minTrap * 0.85 + depth * 0.65 + uTime * 0.07);

    if (hit) {
        float ao = exp(-t * 0.22);
        col += edgeCol * ao * (0.45 + 0.55 * uMid);
    }
    col += palette(uParam3 * 0.5 + 0.45 + depth * 0.5) * glow * (0.70 + 0.30 * uBass + 0.25 * uBeat);

    col = col / (1.0 + col * 0.48);
    col *= clamp(1.14 - 0.24 * dot(uv, uv), 0.22, 1.0);
    FragColor = vec4(col, 1.0);
}
