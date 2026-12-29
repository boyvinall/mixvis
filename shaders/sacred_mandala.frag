#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Petal symmetry count (3..12)
uniform float uParam2; // Breathing zoom factor
uniform float uParam3; // Palette shift (gold/cyan <-> rose/violet)

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.55, 0.48, 0.50);
    vec3 b = vec3(0.45, 0.42, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.05, 0.28, 0.58);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float zoom = mix(0.82, 1.28, uParam2) * (1.0 + 0.05 * sin(uTime * 0.4) - 0.04 * uBass);
    p *= zoom;

    float r = length(p);
    float a = atan(p.y, p.x);

    float petals = floor(mix(3.0, 12.0, uParam1) + 0.5);
    float glow = 0.0;

    // Layer 1: Inner lotus rings rotating gently.
    float rotA = a + uTime * 0.08;
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        float ringR = 0.24 + fi * 0.22 + 0.05 * sin(rotA * petals * (i == 1 ? -1.0 : 1.0) + uTime * 0.35 + fi);
        float d = abs(r - ringR);
        glow += exp(-d * 42.0) * (0.45 + 0.25 * uMid);
    }

    // Layer 2: Flower-of-Life circle intersections.
    vec2 fp = rot(-uTime * 0.06) * p;
    float flowerR = 0.42;
    for (int k = 0; k < 6; k++) {
        float ang = float(k) * (TAU / 6.0);
        vec2 c = vec2(cos(ang), sin(ang)) * flowerR;
        float d = abs(length(fp - c) - flowerR);
        glow += exp(-d * 56.0) * 0.34;
    }

    // Center seed circle & delicate radial spokes.
    glow += exp(-abs(r - 0.14) * 58.0) * (0.65 + 0.35 * uBeat);
    float spoke = abs(sin((a - uTime * 0.04) * petals * 0.5));
    glow += exp(-spoke * 24.0) * smoothstep(0.14, 0.22, r) * smoothstep(0.95, 0.55, r) * (0.22 + 0.28 * uHigh);

    vec3 colA = palette(uParam3 * 0.5 + r * 0.55 + uTime * 0.05);
    vec3 colB = palette(uParam3 * 0.5 + 0.38 - r * 0.35 - uTime * 0.04);
    vec3 col = vec3(0.015, 0.012, 0.032) + mix(colA, colB, clamp(r * 0.9, 0.0, 1.0)) * glow;

    // Soft center aura.
    col += colA * exp(-r * 3.8) * (0.28 + 0.22 * uBass);

    col = col / (1.0 + col * 0.42);
    FragColor = vec4(col, 1.0);
}
