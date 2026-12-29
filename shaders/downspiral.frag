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

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.08, 0.78, 1.00);
    vec3 coolB = vec3(0.12, 0.98, 0.62);
    vec3 midA  = vec3(0.92, 0.18, 0.88);
    vec3 midB  = vec3(0.18, 0.82, 1.00);
    vec3 warmA = vec3(1.00, 0.56, 0.10);
    vec3 warmB = vec3(1.00, 0.16, 0.32);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(TAU * t));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = max(length(p), 0.002);
    float a = atan(p.y, p.x);

    // Logarithmic spiral coordinates.
    float logR = log(r);
    float arms = floor(mix(1.0, 8.0, uParam2) + 0.5);
    float twist = mix(0.4, 11.0, uParam1) + 0.35 * uMid;
    float speed = uTime * 1.15 + 0.22 * uBass;

    float spiral = a * arms + logR * twist * 2.0 - speed;
    float band = abs(sin(spiral));
    float ring = abs(sin(logR * (10.0 + 3.0 * uBass) - speed * 1.4));

    // Crisp chevron ticks woven into the spiral.
    float chevron = smoothstep(0.65, 0.95, cos(a * arms * 2.0 - logR * 12.0 + speed * 2.0));

    float depthFade = smoothstep(0.03, 0.32, r) * exp(-r * 0.45);
    vec3 col = vec3(0.015, 0.01, 0.035);

    vec3 c1 = palette(logR * 0.45 + uTime * 0.14 + a / TAU, uParam3);
    vec3 c2 = palette(logR * 0.65 - uTime * 0.18 + 0.45, uParam3);

    float spiralGlow = (0.045 + 0.02 * uBeat) / (band + 0.055);
    float ringGlow = (0.03 + 0.02 * uHigh) / (ring + 0.055);

    col += c1 * spiralGlow * depthFade * 0.48;
    col += c2 * ringGlow * depthFade * 0.38;
    col += mix(c1, vec3(1.0), 0.35) * chevron * depthFade * (0.12 + 0.28 * uBeat);

    // Abyssal center core with beat ring.
    float core = exp(-abs(r - (0.08 + 0.03 * uBeat)) * 28.0);
    col += mix(c1, vec3(1.0), 0.35) * core * (0.65 + 0.30 * uBeat);

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.32 * dot(p, p), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
