#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Rotation speed
uniform float uParam2; // Checkerboard density / scale
uniform float uParam3; // Palette shift (classic monochrome <-> duotone neon)

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.48, 0.44, 0.56);
    vec3 b = vec3(0.50, 0.46, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.06, 0.36, 0.72);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = length(p);
    // Keep uTime multiplier constant so uParam1 drift never whip-spins at large uTime.
    vec2 rp = rot(uTime * 0.38 + uParam1 * 1.2 + 0.12 * sin(uTime * 0.55)) * p;

    // Pulsating zoom + radial wave breathing with bass and beat.
    float pulse = 1.0 + 0.18 * sin(uTime * 2.6 - r * 3.8) * (0.55 + 0.65 * uBass);
    float zoom = mix(4.5, 11.0, uParam2) * (1.0 - 0.14 * uBeat) * pulse;
    vec2 gp = rp * zoom;

    // Soft anti-aliased checkerboard pattern using screen-space derivatives.
    vec2 f = fract(gp);
    vec2 id = floor(gp);
    float checker = mod(id.x + id.y, 2.0);
    float aa = 0.035 + 0.015 * r;
    float bx = smoothstep(0.0, aa, f.x) * smoothstep(1.0, 1.0 - aa, f.x);
    float by = smoothstep(0.0, aa, f.y) * smoothstep(1.0, 1.0 - aa, f.y);
    float inside = bx * by;

    // Glowing grid seams between tiles.
    float seamDist = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    float seamGlow = exp(-seamDist * (18.0 - 5.0 * uBeat)) * (0.35 + 0.65 * uBeat);

    // Classic monochrome vs shifting neon duotone palette.
    vec3 monoDark  = vec3(0.035, 0.035, 0.055);
    vec3 monoLight = vec3(0.92, 0.94, 0.98);
    vec3 neonDark  = palette(uParam3 + 0.50 + r * 0.25) * 0.18;
    vec3 neonLight = palette(uParam3 + uTime * 0.09 + (id.x - id.y) * 0.04);

    vec3 darkCol  = mix(monoDark, neonDark, uParam3);
    vec3 lightCol = mix(monoLight, neonLight, uParam3);
    vec3 col = mix(darkCol, lightCol, checker * inside + (1.0 - checker) * (1.0 - inside) * 0.08);

    // Pulsing radial ring shimmer across the rotating tiles.
    float ringWave = 0.5 + 0.5 * sin(r * 10.0 - uTime * 3.8);
    float glowAmt = (0.35 + 0.65 * ringWave) * (0.45 + 0.55 * uMid);
    vec3 seamCol = mix(vec3(0.35, 0.85, 1.0), palette(uParam3 + 0.35 + uTime * 0.12), uParam3);
    col += seamCol * seamGlow * glowAmt;

    // Crisp central high-frequency sparkle core.
    col += seamCol * exp(-r * 5.2) * (0.14 + 0.30 * uHigh);

    col *= clamp(1.16 - 0.24 * dot(p, p), 0.26, 1.0);
    col = col / (1.0 + col * 0.35);
    FragColor = vec4(col, 1.0);
}
