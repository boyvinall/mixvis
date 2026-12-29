#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Octahedron <-> sphere morph blend
uniform float uParam2; // Orbiting ring radius
uniform float uParam3; // Glow color shift (cyan <-> magenta)

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float sdTorus(vec3 p, vec2 t) {
    vec2 q = vec2(length(p.xz) - t.x, p.y);
    return length(q) - t.y;
}

float sdOctahedron(vec3 p, float s) {
    p = abs(p);
    return (p.x + p.y + p.z - s) * 0.57735027;
}

float map(vec3 p) {
    vec3 q = p;
    q.xz *= rot(uTime * 0.55);
    q.xy *= rot(uTime * 0.37);

    float oct = sdOctahedron(q, 1.12 + 0.10 * uBass);
    float sphere = length(q) - (0.68 + 0.08 * uMid);
    float morph = clamp(uParam1, 0.0, 1.0);
    float core = mix(oct, sphere, morph);

    // Orbiting dual rings.
    vec3 r1 = p;
    r1.yz *= rot(uTime * 0.65 + 0.7);
    r1.xy *= rot(0.5);
    float torus1 = sdTorus(r1, vec2(mix(0.90, 2.05, uParam2) + 0.08 * uBass, 0.068 + 0.018 * uBeat));

    vec3 r2 = p;
    r2.xz *= rot(-uTime * 0.52);
    r2.yz *= rot(1.1);
    float torus2 = sdTorus(r2, vec2(mix(1.12, 2.45, uParam2) + 0.08 * uMid, 0.055 + 0.015 * uHigh));

    return min(core, min(torus1, torus2));
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.002, 0.0);
    return normalize(vec3(
        map(p + e.xyy) - map(p - e.xyy),
        map(p + e.yxy) - map(p - e.yxy),
        map(p + e.yyx) - map(p - e.yyx)
    ));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 ro = vec3(0.0, 0.0, 4.1 - 0.12 * uBass);
    vec3 rd = normalize(vec3(uv, -1.65));

    float t = 0.0;
    float hit = -1.0;
    float glow = 0.0;
    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        float d = map(p);
        glow += exp(-d * 6.0) * 0.028;
        if (d < 0.002) {
            hit = t;
            break;
        }
        t += d;
        if (t > 12.0) break;
    }

    vec3 col = mix(vec3(0.015, 0.012, 0.045), vec3(0.06, 0.02, 0.12), smoothstep(-1.0, 1.0, uv.y));
    vec3 glowCool = vec3(0.10, 0.92, 1.00);
    vec3 glowMid  = vec3(0.92, 0.24, 0.85);
    vec3 glowWarm = vec3(1.00, 0.56, 0.12);
    vec3 glowCol = uParam3 < 0.5
        ? mix(glowCool, glowMid, uParam3 * 2.0)
        : mix(glowMid, glowWarm, (uParam3 - 0.5) * 2.0);
    col += glowCol * glow * (0.55 + 0.30 * uBeat);

    if (hit > 0.0) {
        vec3 p = ro + rd * hit;
        vec3 n = calcNormal(p);
        vec3 v = -rd;
        vec3 l1 = normalize(vec3(2.2, 2.5, 2.8));
        vec3 l2 = normalize(vec3(-2.4, -1.5, 1.6));

        float diff1 = max(dot(n, l1), 0.0);
        float diff2 = max(dot(n, l2), 0.0);
        float spec1 = pow(max(dot(reflect(-l1, n), v), 0.0), 32.0);
        float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);

        vec3 baseA = mix(vec3(0.05, 0.14, 0.28), vec3(0.28, 0.10, 0.14), uParam3);
        vec3 baseB = mix(vec3(0.12, 0.24, 0.36), vec3(0.36, 0.16, 0.08), uParam3);
        vec3 base = mix(baseA, baseB, 0.5 + 0.5 * n.y);
        vec3 rimCol = mix(vec3(0.15, 0.95, 1.0), vec3(1.0, 0.55, 0.15), uParam3);
        vec3 specCol = mix(vec3(0.45, 0.95, 1.0), vec3(1.0, 0.72, 0.28), uParam3);
        vec3 surf = base * (0.3 + 0.9 * diff1);
        surf += rimCol * (diff2 * 0.45 + fresnel * (0.85 + 0.35 * uHigh));
        surf += specCol * spec1 * (0.7 + 0.35 * uBeat);

        float fog = exp(-hit * 0.16);
        col = mix(col, surf, fog);
    }

    col = col / (1.0 + col * 0.38);
    col *= clamp(1.18 - 0.30 * dot(uv, uv), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
