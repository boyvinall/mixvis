#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1; // Attractor harmonic warp
uniform float     uParam2; // Trail persistence
uniform float     uParam3; // Phase-space palette shift
uniform sampler2D uPrevFrame;

const float TAU = 6.28318530718;

vec3 palette(float t) {
    vec3 a = vec3(0.48, 0.45, 0.56);
    vec3 b = vec3(0.50, 0.46, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.14, 0.42, 0.76);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Gentle zoom/rotation drift keeps the attractor trails alive in phase space.
    vec2 fb = vUV - 0.5;
    float c = cos(0.004), s = sin(0.004);
    fb = mat2(c, -s, s, c) * fb * 0.996;
    vec3 prev = texture(uPrevFrame, clamp(fb + 0.5, 0.002, 0.998)).rgb;
    float decay = mix(0.955, 0.988, uParam2);
    prev *= decay;

    // Lorenz/Clifford-inspired butterfly trajectory projected into 2D.
    float a = mix(1.4, 2.6, uParam1) + 0.15 * sin(uTime * 0.25);
    float b = 1.8 + 0.22 * cos(uTime * 0.19);
    vec3 draw = vec3(0.0);

    for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float t = uTime * 1.15 + fi * 0.785;
        float x = sin(t * a) * 0.65 + cos(t * 0.7 + fi) * 0.32;
        float y = sin(t * b + cos(t * 0.9)) * 0.58;
        vec2 pt = vec2(x, y) * (0.9 + 0.14 * uBass);
        float d = length(p - pt);
        float glow = exp(-d * (28.0 - 6.0 * uBeat)) * (0.28 + 0.32 * uMid);
        draw += palette(uParam3 + fi * 0.12 + uTime * 0.05) * glow;
    }

    // Clamp instead of recursively tone-mapping so trails stay luminous.
    vec3 col = clamp(max(prev, vec3(0.0)) + draw * 0.55, 0.0, 1.0);
    FragColor = vec4(col, 1.0);
}
