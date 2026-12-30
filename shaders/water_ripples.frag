#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Ripple spatial frequency
uniform float uParam2; // Wave propagation speed
uniform float uParam3; // Water tint (teal <-> sapphire/violet)

const float TAU = 6.28318530718;

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float freq = mix(10.0, 22.0, uParam1);
    // Keep uTime multiplier constant so uParam2 drift never causes phase jumps at large uTime.
    float t = uTime * 2.1 + uParam2 * 1.6;

    // Three gentle orbiting ripple emitters creating smooth water interference.
    float wave = 0.0;
    vec2 grad = vec2(0.0);
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        vec2 c = vec2(
            sin(uTime * (0.28 + 0.07 * fi) + fi * 2.094),
            cos(uTime * (0.23 + 0.09 * fi) + fi * 1.7)
        ) * 0.55;
        vec2 diff = p - c;
        float d = max(length(diff), 0.02);
        float falloff = exp(-d * 0.95);
        float ph = d * freq - t + fi * 1.3;
        wave += sin(ph) * falloff;
        grad += (diff / d) * cos(ph) * falloff;
    }

    vec3 n = normalize(vec3(-grad.x * 0.55, -grad.y * 0.55, 1.0));
    vec3 light = normalize(vec3(0.35, 0.45, 0.85));
    float diffLight = max(dot(n, light), 0.0);
    float spec = pow(max(dot(reflect(-light, n), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);

    vec3 deepTeal   = vec3(0.02, 0.14, 0.22);
    vec3 brightTeal = vec3(0.18, 0.82, 0.86);
    vec3 deepIndigo = vec3(0.05, 0.04, 0.24);
    vec3 brightLav  = vec3(0.55, 0.48, 0.96);

    vec3 deepCol   = mix(deepTeal, deepIndigo, uParam3);
    vec3 crestCol  = mix(brightTeal, brightLav, uParam3);

    vec3 col = mix(deepCol, crestCol, clamp(0.28 + 0.36 * wave + 0.25 * diffLight, 0.0, 1.0));
    col += mix(crestCol, vec3(0.95, 0.98, 1.0), 0.65) * spec * (0.55 + 0.45 * uHigh + 0.35 * uBeat);

    // Subtle glowing concentric crest sheen tied to bass.
    float sheen = smoothstep(0.65, 1.35, wave) * (0.18 + 0.32 * uBass);
    col += crestCol * sheen;

    // Gentle soft ambient vignette.
    col *= clamp(1.12 - 0.22 * dot(p, p), 0.32, 1.0);
    col = col / (1.0 + col * 0.35);
    FragColor = vec4(col, 1.0);
}
