#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Portal ring radius
uniform float uParam2; // Turbulence distortion amount
uniform float uParam3; // Ember color mix (magenta <-> amber)

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p *= 2.05;
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = length(p);
    float a = atan(p.y, p.x);

    // Molten turbulent distortion around the portal gate.
    float turb = fbm(vec2(a * 2.6, r * 4.5 - uTime * 1.1));
    float ringR = (0.50 + 0.24 * uParam1) + 0.08 * uBass + (turb - 0.5) * (0.08 + 0.18 * uParam2 + 0.10 * uMid);
    float ringD = abs(r - ringR);

    // Deep violet furnace background.
    vec3 col = mix(vec3(0.025, 0.008, 0.045), vec3(0.09, 0.015, 0.085), exp(-r * 1.6));

    // Inner void heat haze.
    float inside = smoothstep(ringR + 0.04, ringR - 0.25, r);
    float swirl = fbm(p * 3.0 + vec2(sin(uTime * 0.4), cos(uTime * 0.4)));
    col += mix(vec3(0.28, 0.04, 0.35), vec3(0.95, 0.22, 0.08), swirl) * inside * (0.28 + 0.22 * uMid);

    // Glowing furnace portal rim.
    float core = exp(-ringD * (20.0 - 6.0 * uBeat));
    float halo = (0.045 + 0.03 * uBeat) / (ringD + 0.055);
    vec3 emberCol = mix(vec3(0.95, 0.18, 0.55), vec3(1.0, 0.62, 0.12), clamp(turb * 0.8 + uParam3 * 0.6 + 0.15 * uHigh, 0.0, 1.0));
    col += emberCol * halo * 0.48;
    col += vec3(1.0, 0.90, 0.68) * core * (0.85 + 0.65 * uBeat);

    // Rising embers / sparks.
    vec2 eg = vUV * vec2(26.0, 16.0);
    eg.y -= uTime * (1.8 + 0.8 * uBass);
    vec2 eid = floor(eg);
    vec2 ef = fract(eg) - 0.5;
    float eh = hash(eid);
    if (eh > 0.86) {
        vec2 off = vec2(sin(uTime * 2.0 + eh * 30.0) * 0.25, 0.0);
        float spark = exp(-dot(ef - off, ef - off) * 55.0);
        col += mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.25, 0.72), fract(eh * 19.0)) * spark * (0.6 + 0.6 * uHigh);
    }

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.30 * dot(p, p), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
