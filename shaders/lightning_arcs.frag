#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Arc jitter intensity
uniform float uParam2; // Branch count (2..5)
uniform float uParam3; // Plasma hue shift (electric blue <-> violet/amber)

const float TAU = 6.28318530718;

float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

float noise1(float x) {
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash11(i), hash11(i + 1.0), f);
}

float fbm1(float x) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) {
        v += a * (noise1(x) * 2.0 - 1.0);
        x *= 2.15;
        a *= 0.5;
    }
    return v;
}

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.08, 0.72, 1.00);
    vec3 coolB = vec3(0.18, 0.98, 0.85);
    vec3 midA  = vec3(0.88, 0.18, 1.00);
    vec3 midB  = vec3(0.45, 0.25, 1.00);
    vec3 warmA = vec3(1.00, 0.56, 0.08);
    vec3 warmB = vec3(1.00, 0.20, 0.28);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(TAU * t));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float jitter = mix(0.22, 0.58, uParam1) * (0.75 + 0.55 * uBass);
    int bolts = int(floor(mix(2.0, 5.0, uParam2) + 0.5));

    vec3 col = vec3(0.015, 0.015, 0.04);
    float totalEnergy = 0.0;

    for (int i = 0; i < 5; i++) {
        if (i >= bolts) break;
        float fi = float(i);
        // Quantized arc flicker gives convincing electric snap.
        float snap = floor(uTime * (6.0 + fi * 1.5)) * 1.37;
        float yOff = (fi - float(bolts - 1) * 0.5) * 0.24;
        float env = smoothstep(1.9, 0.15, abs(p.x));
        float pathY = yOff + fbm1(p.x * (2.6 + fi * 0.4) + snap + fi * 7.3) * jitter * env;
        float d = abs(p.y - pathY);

        float core = exp(-d * 62.0);
        float glow = exp(-d * (10.0 - 3.0 * uBeat)) * (0.35 + 0.55 * uBeat);
        vec3 boltCol = palette(fi * 0.22 + uTime * 0.08, uParam3);
        col += mix(boltCol, vec3(0.95, 0.98, 1.0), 0.50) * core * (0.85 + 0.40 * uHigh);
        col += boltCol * glow * 0.72;
        totalEnergy += glow;
    }

    // Charged background atmospheric storm glow.
    col += palette(0.1, uParam3) * exp(-length(p) * 1.5) * (0.14 + 0.22 * uMid + 0.10 * totalEnergy);
    col = col / (1.0 + col * 0.42);
    FragColor = vec4(col, 1.0);
}
