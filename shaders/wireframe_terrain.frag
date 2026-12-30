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

vec3 palette(float t) {
    vec3 a = vec3(0.48, 0.44, 0.54);
    vec3 b = vec3(0.50, 0.48, 0.46);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.00, 0.33, 0.67);
    return a + b * cos(6.2831853 * (c * t + d));
}

float terrainHeight(vec2 p) {
    float wave1 = sin(p.x * 0.85 + uTime * 0.4) * cos(p.y * 0.6);
    float wave2 = sin(p.x * 1.9 - p.y * 1.3 + uTime * 0.25) * 0.35;
    float valley = smoothstep(0.4, 3.2, abs(p.x));
    return (wave1 * 0.55 + wave2) * (0.10 + 0.65 * uParam1 + 0.12 * uBass) * (0.4 + 0.85 * valley);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Smooth variable roll that speeds up, slows down, and reverses gently (max ~0.31 rad/s).
    float roll = 1.45 * sin(uTime * 0.11) + 0.65 * sin(uTime * 0.23 + 1.3);
    float cr = cos(roll), sr = sin(roll);
    p = mat2(cr, -sr, sr, cr) * p;

    // Center horizon at y = 0.0 with a pure black gap separating the mirrored planes.
    float dy = abs(p.y);
    float gap = 0.085 - 0.01 * uBeat;
    float py = dy - gap;

    vec3 col = vec3(0.0);
    if (py > 0.0) {
        col = vec3(0.02, 0.015, 0.05);
        float skyGlow = exp(-py * 6.5);
        vec3 skyCol = mix(palette(0.62 + uParam3 * 0.4 + uTime * 0.05), palette(0.88 + uParam3 * 0.4 + uTime * 0.06), clamp(uMid + 0.25 * uBeat, 0.0, 1.0));
        col += skyCol * skyGlow * 0.42;

        // Mirrored perspective wireframe terrain planes.
        float depth = 1.0 / max(py, 0.018);
        vec2 world = vec2(p.x * depth * 0.72, depth * 0.85 + uTime * 2.4 + uParam2 * 1.2);
        float h = terrainHeight(world);
        world.y += h * 0.25;

        vec2 grid = abs(fract(world - 0.5) - 0.5) / max(fwidth(world), vec2(0.001));
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);
        float fade = exp(-depth * 0.070);
        float edgeMask = smoothstep(0.0, 0.018, py);

        // Smooth uniform palette per plane (gentle depth gradient, no patchy per-tile shifts).
        float planeOffset = p.y > 0.0 ? 0.32 : 0.0;
        float colorT = uParam3 * 0.5 + planeOffset + uTime * 0.05 + depth * 0.012;
        vec3 gridCol = palette(colorT);
        float reflGain = p.y > 0.0 ? 0.90 : 1.0;
        col += gridCol * line * fade * (0.95 + 0.65 * uBeat + 0.35 * uHigh) * reflGain;
        col += gridCol * 0.16 * fade * clamp(h + 0.45, 0.0, 1.0) * reflGain;

        // Crisp glowing neon rim lines strictly on the terrain side of the black gap.
        float rim = exp(-py * 85.0);
        col += palette(uParam3 * 0.5 + uTime * 0.08 + 0.15 + planeOffset) * rim * (0.65 + 0.35 * uBeat);

        // Clean cut to pure black at the horizon gap edge.
        col *= edgeMask;
    }

    // Subtle scanline shimmer.
    float scan = 0.96 + 0.04 * sin(vUV.y * uResolution.y * 1.1);
    col *= scan;

    // Vignette.
    col *= clamp(1.18 - 0.32 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
