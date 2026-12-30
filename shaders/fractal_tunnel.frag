#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Twist intensity
uniform float uParam2; // Radial spoke count (6..12)
uniform float uParam3; // Color palette shift

const float TAU = 6.2831853;

// Audio-reactive twisting geometric tunnel with beat-pulsing rings and high-frequency shimmer.
void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
    float r = length(uv);
    float a = atan(uv.y, uv.x);

    // Subtle bass camera breathe.
    float zoom = 1.0 - 0.05 * uBass - 0.03 * uBeat;
    float rz = max(r * zoom, 0.001);

    float rDepth = 0.42 / (rz + 0.045);
    float depth = rDepth + uTime * 1.15 + uBass * 0.25;
    // Multiply uParam1 only by radial depth so large uTime never causes twist whip-panning.
    float twist = rDepth * (0.18 + 0.32 * uParam1) + uTime * 0.55 + 0.22 * sin(uTime * 0.42) + uMid * 0.25;
    float angle = a + twist;

    // Sharp glowing rings and radial spokes.
    float ringDist = abs(fract(depth) - 0.5);
    float rings = smoothstep(0.42, 0.495, ringDist);
    float ringGlow = exp(-12.0 * (0.5 - ringDist));

    // Cross-fade integer spoke counts so fract() wraps seamlessly across the atan branch cut (±π).
    float rawSpokes = mix(6.0, 12.0, uParam2);
    float s0 = floor(rawSpokes);
    float s1 = s0 + 1.0;
    float sBlend = smoothstep(0.0, 1.0, fract(rawSpokes));
    float spokeDist0 = abs(fract(angle * s0 / TAU) - 0.5);
    float spokeDist1 = abs(fract(angle * s1 / TAU) - 0.5);
    float spokes = mix(smoothstep(0.44, 0.495, spokeDist0), smoothstep(0.44, 0.495, spokeDist1), sBlend);

    // Center dark void fades smoothly into bright tunnel walls.
    float tunnelMask = smoothstep(0.03, 0.32, r);
    float pattern = max(rings, spokes * 0.7) * tunnelMask;

    vec3 colA = vec3(0.98, 0.22, 0.56);
    vec3 colB = vec3(0.10, 0.92, 0.88);
    vec3 colC = vec3(0.58, 0.20, 1.0);
    float hueMix = 0.5 + 0.5 * sin(depth * 0.55 + uHigh * 3.0 + uParam3 * 4.0);
    vec3 wallCol = mix(colA, colB, hueMix);
    wallCol = mix(wallCol, colC, 0.25 + 0.25 * cos(angle * 2.0 + uTime * 0.5));

    // Ambient depth glow + crisp geometric lines.
    vec3 col = wallCol * (pattern * (0.9 + 0.6 * uBeat) + ringGlow * 0.25 * tunnelMask * (0.7 + 0.5 * uMid));

    // Hot white-cyan core rim pulsing on beats.
    float core = exp(-r * 7.5) * (0.45 + 0.55 * uBeat);
    col += mix(vec3(1.0, 0.5, 0.85), vec3(0.6, 0.95, 1.0), 0.5 + 0.5 * sin(uTime)) * core;

    // High-frequency sparkle highlights along spokes.
    float sparkle = pow(max(0.0, cos(depth * 6.0 - uTime * 4.0)), 16.0) * spokes * tunnelMask;
    col += vec3(1.0, 0.98, 0.9) * sparkle * uHigh * 0.9;

    FragColor = vec4(col, 1.0);
}
