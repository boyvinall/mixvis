#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Laser sweep amplitude
uniform float uParam2; // Haze density
uniform float uParam3; // Beam color mix (cyan <-> magenta)

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

float beam(vec2 p, vec2 origin, float angle, float width) {
    vec2 dir = vec2(cos(angle), sin(angle));
    vec2 rel = p - origin;
    float along = dot(rel, dir);
    if (along < 0.0) return 0.0;
    float perp = abs(rel.x * dir.y - rel.y * dir.x);
    float core = exp(-perp / max(width, 0.002));
    float falloff = exp(-along * 0.48);
    return core * falloff;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Atmospheric stage haze.
    float haze = (0.42 + 0.36 * uParam2) + 0.35 * noise(p * 2.6 + vec2(uTime * 0.18, -uTime * 0.12));
    vec3 col = mix(vec3(0.01, 0.012, 0.03), vec3(0.035, 0.018, 0.07), haze * (1.0 - smoothstep(-1.0, 1.0, p.y)));

    // Sweeping arena laser array from top truss and stage corners.
    float width = 0.010 + 0.010 * uBass;
    for (float i = 0.0; i < 6.0; i++) {
        float x = mix(-1.25, 1.25, i / 5.0);
        vec2 origin = vec2(x, 1.08);
        float sweep = -1.570796 + sin(uTime * (0.75 + 0.14 * i) + i * 1.1) * (0.38 + 0.42 * uParam1 + 0.18 * uMid);
        float b = beam(p, origin, sweep, width);
        vec3 lCol = mix(vec3(0.10, 0.92, 1.0), vec3(1.0, 0.18, 0.72), fract(mod(i, 2.0) * 0.6 + uParam3 * 0.6));
        col += lCol * b * haze * (0.52 + 0.58 * uBeat);

        // Bright truss emitter diode.
        float emitter = exp(-length(p - origin) * 14.0);
        col += lCol * emitter * (0.65 + 0.5 * uHigh);
    }

    // Horizon strobe wash on strong beats.
    float horizon = exp(-abs(p.y + 0.25) * 6.5) * (0.18 + 0.65 * uBeat);
    col += mix(vec3(0.20, 0.75, 1.0), vec3(0.95, 0.25, 0.85), 0.5 + 0.5 * sin(uTime * 0.5)) * horizon * haze;

    // Crossed upward scan beams from stage floor.
    for (float j = 0.0; j < 2.0; j++) {
        float side = j == 0.0 ? -1.0 : 1.0;
        vec2 origin = vec2(side * 1.35, -1.05);
        float ang = (side < 0.0 ? 0.65 : 2.49) + sin(uTime * 0.9 + j * 2.0) * 0.35;
        float b = beam(p, origin, ang, width * 1.3);
        col += vec3(0.45, 0.95, 0.85) * b * haze * (0.45 + 0.45 * uMid);
    }

    col = col / (1.0 + col * 0.45);
    col *= clamp(1.16 - 0.26 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
