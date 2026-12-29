#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Spiral twist tightness
uniform float uParam2; // Arm count (1..8)
uniform float uParam3; // Palette phase offset

const float TAU = 6.28318530718;

vec3 palette(float t) {
    vec3 a = vec3(0.42, 0.36, 0.56);
    vec3 b = vec3(0.50, 0.46, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.65, 0.25, 0.08);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = max(length(p), 0.002);
    float a = atan(p.y, p.x);

    // Logarithmic spiral coordinates.
    float logR = log(r);
    float arms = floor(mix(1.0, 8.0, uParam2) + 0.5);
    float twist = 2.0 + 3.0 * uParam1 + 0.9 * uMid;
    float speed = uTime * (1.1 + 0.45 * uBass);

    float spiral = a * arms + logR * twist * 2.0 - speed;
    float band = abs(sin(spiral));
    float ring = abs(sin(logR * (10.0 + 3.0 * uBass) - speed * 1.4));

    // Crisp chevron ticks woven into the spiral.
    float chevron = smoothstep(0.65, 0.95, cos(a * arms * 2.0 - logR * 12.0 + speed * 2.0));

    float depthFade = smoothstep(0.03, 0.32, r) * exp(-r * 0.45);
    vec3 col = vec3(0.015, 0.01, 0.035);

    vec3 c1 = palette(logR * 0.45 + uTime * 0.14 + uParam3 + a / TAU);
    vec3 c2 = palette(logR * 0.65 - uTime * 0.18 + uParam3 + 0.45);

    float spiralGlow = (0.045 + 0.03 * uBeat) / (band + 0.055);
    float ringGlow = (0.03 + 0.025 * uHigh) / (ring + 0.055);

    col += c1 * spiralGlow * depthFade * 0.48;
    col += c2 * ringGlow * depthFade * 0.38;
    col += mix(c1, vec3(1.0), 0.35) * chevron * depthFade * (0.12 + 0.38 * uBeat);

    // Abyssal center core with beat ring.
    float core = exp(-abs(r - (0.08 + 0.04 * uBeat)) * 28.0);
    col += vec3(0.45, 0.85, 1.0) * core * (0.65 + 0.6 * uBeat);

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.32 * dot(p, p), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
