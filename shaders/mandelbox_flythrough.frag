#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Fractal folding scale
uniform float uParam2; // Flythrough speed
uniform float uParam3; // Neon glow palette shift

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.06, 0.80, 1.00);
    vec3 coolB = vec3(0.10, 0.98, 0.62);
    vec3 midA  = vec3(0.92, 0.16, 0.88);
    vec3 midB  = vec3(0.22, 0.78, 1.00);
    vec3 warmA = vec3(1.00, 0.60, 0.10);
    vec3 warmB = vec3(1.00, 0.16, 0.30);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(TAU * t));
}

// Hollow box-folded Mandelbox corridor returning (dist, orbitTrap).
vec2 mapScene(vec3 p) {
    // Keep uTime multiplier constant so uParam2 drift never whip-pans at large uTime.
    vec3 z = p;
    z.z += uTime * 0.95 + uParam2 * 0.6;
    z = mod(z + 2.0, 4.0) - 2.0;

    // Carve an open central tunnel so the camera always sees sweeping folded walls.
    float tunnel = length(p.xy) - 0.58;

    float scale = mix(1.85, 2.35, uParam1) + 0.06 * sin(uTime * 0.31);
    vec3 c = vec3(0.75, 0.55, 0.45);
    float dr = 1.0;
    float trap = 1e6;

    for (int i = 0; i < 6; i++) {
        z = abs(z) - c;
        float r2 = dot(z, z);
        trap = min(trap, r2);
        if (r2 < 0.25) {
            float m = 4.0;
            z *= m;
            dr *= m;
        } else if (r2 < 1.0) {
            float m = 1.0 / r2;
            z *= m;
            dr *= m;
        }
        z = z * scale - c * 0.4;
        dr = dr * abs(scale) + 1.0;
    }

    float boxDist = (length(max(abs(z) - vec3(0.45), 0.0)) - 0.06) / abs(dr);
    return vec2(max(boxDist, -tunnel), trap);
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 ro = vec3(0.0, 0.0, 0.0);
    vec3 rd = normalize(vec3(uv, 1.35));
    rd.xy *= rot(uTime * 0.14 + 0.18 * sin(uTime * 0.29));
    rd.xz *= rot(0.14 * sin(uTime * 0.17));

    float t = 0.05;
    vec3 glowCol = vec3(0.0);
    float minTrap = 1e6;
    bool hit = false;

    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        vec2 res = mapScene(p);
        float d = res.x;
        minTrap = min(minTrap, res.y);
        vec3 stepCol = palette(res.y * 0.55 + t * 0.08 + uTime * 0.05, uParam3);
        glowCol += stepCol * exp(-abs(d) * 34.0) * 0.048;
        if (d < 0.004) {
            hit = true;
            break;
        }
        t += max(d * 0.72, 0.015);
        if (t > 12.0) break;
    }

    float depth = clamp(t / 12.0, 0.0, 1.0);
    vec3 col = vec3(0.012, 0.010, 0.028);

    if (hit) {
        vec3 surfCol = palette(minTrap * 0.65 + uTime * 0.07, uParam3);
        float fog = exp(-t * 0.22);
        col += surfCol * fog * (0.65 + 0.35 * uMid);
    }

    col += glowCol * (0.80 + 0.25 * uBass + 0.22 * uBeat) * (1.0 - 0.35 * depth);
    col = col / (1.0 + col * 0.55);
    col *= clamp(1.14 - 0.24 * dot(uv, uv), 0.22, 1.0);
    FragColor = vec4(col, 1.0);
}
