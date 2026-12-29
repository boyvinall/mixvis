#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Grid line frequency
uniform float uParam2; // Angular interference offset
uniform float uParam3; // Palette shift

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.44, 0.52);
    vec3 b = vec3(0.52, 0.48, 0.46);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.0, 0.33, 0.67);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float freq = mix(14.0, 34.0, uParam1) + 4.0 * uBass;
    float driftAngle = mix(0.08, 0.55, uParam2) * sin(uTime * 0.27) + 0.15 * uMid;

    // Layer A: concentric radial rings from slightly orbiting center A.
    vec2 cA = vec2(sin(uTime * 0.42), cos(uTime * 0.31)) * (0.18 + 0.08 * uBass);
    float rA = length(p - cA);
    float ringA = sin(rA * freq * 2.2 - uTime * 2.1);

    // Layer B: concentric radial rings from opposite orbiting center B.
    vec2 cB = -cA * 0.9;
    float rB = length(p - cB);
    float ringB = sin(rB * freq * (2.2 + 0.06 * sin(uTime * 0.5)) - uTime * 1.7);

    // Layer C: rotated optical line grid.
    vec2 rp = rot(driftAngle + uTime * 0.09) * p;
    float grid = sin(rp.x * freq * 1.45) * sin(rp.y * freq * 1.45);

    // Combine into moiré interference bands.
    float moire = ringA * ringB;
    float sharp = smoothstep(0.15, 0.92, abs(moire));
    float lattice = smoothstep(0.35, 0.96, abs(grid));
    float combined = mix(sharp, sharp * 0.65 + lattice * 0.55, 0.42 + 0.25 * uHigh);

    vec3 colA = palette(uParam3 * 0.5 + rA * 0.55 - uTime * 0.08);
    vec3 colB = palette(uParam3 * 0.5 + 0.45 + rB * 0.45 + uTime * 0.06);
    vec3 col = mix(colA, colB, 0.5 + 0.5 * moire) * combined;

    // Electric highlight along peak constructive interference.
    float highlight = pow(max(0.0, moire), 6.0) * (0.45 + 0.85 * uBeat);
    col += mix(vec3(0.95, 0.98, 1.0), colB, 0.35) * highlight;

    // Subtle dark base and radial falloff so edges frame the illusion cleanly.
    col = max(col, vec3(0.015, 0.012, 0.03));
    col *= clamp(1.12 - 0.24 * dot(p, p), 0.25, 1.0);
    col = col / (1.0 + col * 0.35);

    FragColor = vec4(col, 1.0);
}
