#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Terrain ridge height multiplier
uniform float uParam2; // Forward scroll speed
uniform float uParam3; // Grid color balance (cyan <-> magenta)

float terrainHeight(vec2 p) {
    float wave1 = sin(p.x * 0.85 + uTime * 0.4) * cos(p.y * 0.6);
    float wave2 = sin(p.x * 1.9 - p.y * 1.3 + uTime * 0.25) * 0.35;
    float valley = smoothstep(0.4, 3.2, abs(p.x));
    return (wave1 * 0.55 + wave2) * (0.25 + 2.15 * uParam1 + 0.35 * uBass) * (0.4 + 0.85 * valley);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 col = vec3(0.02, 0.015, 0.05);

    // Horizon glow sky.
    float skyGlow = exp(-abs(p.y - 0.12) * 5.0);
    col += mix(vec3(0.18, 0.04, 0.32), vec3(0.95, 0.22, 0.58), clamp(uMid + 0.2 * uBeat, 0.0, 1.0)) * skyGlow * 0.55;

    // Perspective wireframe terrain below horizon.
    if (p.y < 0.14) {
        float depth = 1.0 / max(0.14 - p.y, 0.015);
        vec2 world = vec2(p.x * depth * 0.72, depth * 0.85 + uTime * (1.8 + 2.2 * uParam2) + 0.30 * uBass);
        float h = terrainHeight(world);
        world.y += h * 0.55;

        vec2 grid = abs(fract(world - 0.5) - 0.5) / max(fwidth(world), vec2(0.001));
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);
        float fade = exp(-depth * 0.075);

        vec3 gridCol = mix(vec3(0.12, 0.90, 1.0), vec3(1.0, 0.28, 0.78), clamp(h * 0.5 + 0.25 + 0.5 * uParam3, 0.0, 1.0));
        col += gridCol * line * fade * (0.9 + 0.65 * uBeat + 0.35 * uHigh);
        col += vec3(0.08, 0.03, 0.16) * fade * clamp(h + 0.4, 0.0, 1.0);
    }

    // Subtle scanline shimmer.
    float scan = 0.96 + 0.04 * sin(vUV.y * uResolution.y * 1.1);
    col *= scan;

    // Vignette.
    col *= clamp(1.18 - 0.32 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
