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
uniform float uParam2; // Pillar spacing along Z
uniform float uParam3; // Strip accent color (cyan <-> magenta)

float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float map(vec3 p, out float strip) {
    // Repeat corridor depth along Z.
    vec3 rp = p;
    float spacing = mix(2.4, 4.4, uParam2);
    rp.z = mod(rp.z, spacing) - spacing * 0.5;

    // Brutalist side monolith pillars.
    vec3 mp = vec3(abs(rp.x) - 2.35, rp.y, rp.z);
    float pillar = sdBox(mp, vec3(0.55, 2.4, 0.68));

    // Floor and ceiling slabs.
    float floorD = p.y + 1.45;
    float ceilD = 1.65 - p.y;

    // Glowing vertical light strip recessed along each pillar edge.
    float stripD = sdBox(vec3(abs(rp.x) - 1.79, rp.y, rp.z), vec3(0.035, 2.2, 0.05));
    strip = stripD;

    return min(pillar, min(floorD, ceilD));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    float travel = uTime * (2.2 + 2.6 * uParam1 + 1.2 * uBass);
    vec3 ro = vec3(sin(uTime * 0.35) * 0.28, -0.15 + cos(uTime * 0.5) * 0.08, travel);
    vec3 rd = normalize(vec3(uv, 1.45));

    float t = 0.0;
    float hit = -1.0;
    float stripGlow = 0.0;
    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        float strip = 10.0;
        float d = map(p, strip);
        stripGlow += exp(-strip * 7.5) * 0.045;
        if (d < 0.004) {
            hit = t;
            break;
        }
        t += max(d, 0.03);
        if (t > 28.0) break;
    }

    vec3 fogCol = vec3(0.02, 0.015, 0.055);
    vec3 lightCol = mix(vec3(0.15, 0.85, 1.0), vec3(1.0, 0.22, 0.62), clamp(0.15 + 0.7 * uParam3 + 0.15 * sin(uTime * 0.4 + 0.6 * uMid), 0.0, 1.0));
    vec3 col = fogCol;

    if (hit > 0.0) {
        vec3 p = ro + rd * hit;
        float fog = exp(-hit * 0.085);
        float checker = 0.78 + 0.22 * step(0.0, sin(p.z * 3.14159) * sin(p.x * 3.14159));
        vec3 mat = vec3(0.06, 0.065, 0.095) * checker;

        // Subtle horizon bounce light along the wet floor.
        float floorRefl = smoothstep(-0.9, -1.45, p.y) * exp(-abs(p.x) * 0.9);
        mat += lightCol * floorRefl * (0.28 + 0.35 * uBeat);

        col = mix(fogCol, mat, fog);
    }

    // Glowing architectural strips + distant vanishing portal.
    col += lightCol * stripGlow * (0.52 + 0.65 * uBeat);
    float endGlow = exp(-length(uv) * 3.4) * (0.25 + 0.45 * uHigh);
    col += mix(lightCol, vec3(0.85, 0.95, 1.0), 0.4) * endGlow;

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.32 * dot(uv, uv), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
