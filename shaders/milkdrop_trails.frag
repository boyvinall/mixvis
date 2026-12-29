#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1; // Feedback swirl twist rate
uniform float     uParam2; // Trail persistence / zoom speed
uniform float     uParam3; // Palette shift
uniform sampler2D uPrevFrame;

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.50, 0.44, 0.58);
    vec3 b = vec3(0.50, 0.46, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.10, 0.38, 0.72);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV - 0.5;
    float aspect = uResolution.x / max(uResolution.y, 1.0);

    // MilkDrop-style inward zoom + swirl feedback warp.
    float zoom = 0.985 - 0.012 * uBass - 0.008 * uParam2;
    float twist = (0.008 + 0.020 * uParam1) * sin(uTime * 0.45) + 0.010 * (uMid - 0.5);
    vec2 warp = p;
    warp.x *= aspect;
    warp *= zoom;
    warp *= rot(twist);
    warp.x /= aspect;
    vec2 prevUV = clamp(warp + 0.5, 0.001, 0.999);

    vec3 prev = texture(uPrevFrame, prevUV).rgb;
    // Slight chromatic channel drift gives luminous rainbow echoes.
    float decay = 0.90 + 0.06 * uParam2;
    prev = vec3(
        texture(uPrevFrame, clamp(prevUV + vec2(0.0015, 0.0), 0.001, 0.999)).r,
        prev.g,
        texture(uPrevFrame, clamp(prevUV - vec2(0.0015, 0.0), 0.001, 0.999)).b
    ) * decay;

    // Seed luminous audio-reactive Lissajous / orb emitters at the center.
    vec2 cp = p;
    cp.x *= aspect;
    vec3 seed = vec3(0.0);
    for (float i = 0.0; i < 4.0; i++) {
        float phase = i * 1.570796 + uTime * (1.2 + 0.25 * i);
        float rad = 0.22 + 0.14 * uBass + 0.08 * sin(uTime * 0.9 + i);
        vec2 orb = vec2(cos(phase * 1.3), sin(phase * 0.9)) * rad;
        float d = length(cp - orb);
        float glow = exp(-d * (22.0 - 8.0 * uBeat)) * (0.55 + 0.65 * uBeat);
        seed += palette(uTime * 0.18 + i * 0.25 + uParam3 * 0.5) * glow;
    }

    // Center beat ring pulse.
    float ringR = 0.14 + 0.12 * uBass;
    float ring = exp(-abs(length(cp) - ringR) * 38.0) * (0.3 + 0.7 * uHigh);
    seed += palette(uTime * 0.25 + uParam3 * 0.5 + 0.5) * ring;

    vec3 col = max(prev, vec3(0.0)) + seed * 0.62;
    col = col / (1.0 + col * 0.18);
    FragColor = vec4(col, 1.0);
}
