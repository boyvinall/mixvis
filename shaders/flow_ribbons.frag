#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1; // Curl flow frequency
uniform float     uParam2; // Ribbon trail persistence
uniform float     uParam3; // Ink palette shift
uniform sampler2D uPrevFrame;

const float TAU = 6.28318530718;

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.46, 0.54);
    vec3 b = vec3(0.46, 0.44, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.20, 0.48, 0.78);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    p.x *= aspect;

    // Smooth divergence-free curl flow field advecting previous ribbons across the frame.
    float freq = mix(2.4, 5.2, uParam1);
    float s = sin(p.y * freq + uTime * 0.42) + 0.55 * cos(p.x * freq * 1.3 - uTime * 0.31);
    float c = cos(p.x * freq - uTime * 0.37) - 0.55 * sin(p.y * freq * 1.3 + uTime * 0.27);
    vec2 flow = vec2(s, c) * (0.0042 + 0.0028 * uMid);

    vec2 prevUV = clamp(vUV - flow, 0.002, 0.998);
    vec3 prev = texture(uPrevFrame, prevUV).rgb;
    float decay = mix(0.965, 0.992, uParam2);
    prev *= decay;

    // Seed luminous ribbon emitters drifting along wide intersecting Lissajous orbits.
    vec3 seed = vec3(0.0);
    for (int i = 0; i < 6; i++) {
        float fi = float(i);
        float phase = uTime * (0.58 + 0.11 * fi) + fi * 1.0472;
        vec2 emitter = vec2(
            sin(phase * 1.15) * (0.78 + 0.18 * cos(phase * 0.45)),
            cos(phase * 0.85) * 0.68
        );
        float d = length(p - emitter);
        float dotGlow = exp(-d * (22.0 - 5.0 * uBass)) * (0.34 + 0.32 * uBeat);
        seed += palette(uParam3 * 0.5 + fi * 0.16 + uTime * 0.06) * dotGlow;
    }

    // Clamp rather than recursively tone-mapping prev so ribbons stay vibrant across the screen.
    vec3 col = clamp(max(prev, vec3(0.0)) + seed * 0.55, 0.0, 1.0);
    FragColor = vec4(col, 1.0);
}
