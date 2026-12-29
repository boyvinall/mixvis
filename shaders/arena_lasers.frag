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
    float hazeNoise = noise(p * 2.6 + vec2(uTime * 0.18, -uTime * 0.12));
    float haze = mix(0.18, 1.30, uParam2) * (0.45 + 0.85 * hazeNoise);
    vec3 coolCol = vec3(0.08, 0.94, 1.00);
    vec3 midCol  = vec3(0.95, 0.18, 0.78);
    vec3 warmCol = vec3(1.00, 0.56, 0.10);
    vec3 primaryCol = uParam3 < 0.5
        ? mix(coolCol, midCol, uParam3 * 2.0)
        : mix(midCol, warmCol, (uParam3 - 0.5) * 2.0);
    vec3 secondaryCol = uParam3 < 0.5
        ? mix(vec3(0.12, 1.00, 0.62), coolCol, uParam3 * 2.0)
        : mix(coolCol, vec3(1.00, 0.18, 0.34), (uParam3 - 0.5) * 2.0);

    vec3 fogTint = mix(vec3(0.01, 0.012, 0.03), primaryCol * 0.16, clamp(haze * 0.55, 0.0, 1.0));
    vec3 col = mix(vec3(0.01, 0.012, 0.03), fogTint, 1.0 - smoothstep(-1.0, 1.0, p.y));

    // Sweeping arena laser array from top truss and stage corners.
    float width = 0.010 + 0.008 * uBass;
    float sweepAmp = mix(0.10, 1.15, uParam1) + 0.10 * uMid;
    for (float i = 0.0; i < 6.0; i++) {
        float x = mix(-1.25, 1.25, i / 5.0);
        vec2 origin = vec2(x, 1.08);
        float sweep = -1.570796 + sin(uTime * (0.75 + 0.14 * i) + i * 1.1) * sweepAmp;
        float b = beam(p, origin, sweep, width);
        vec3 lCol = mod(i, 2.0) < 0.5 ? primaryCol : secondaryCol;
        col += lCol * b * (0.35 + haze * 0.85) * (0.58 + 0.28 * uBeat);

        // Bright truss emitter diode.
        float emitter = exp(-length(p - origin) * 14.0);
        col += lCol * emitter * (0.65 + 0.35 * uHigh);
    }

    // Horizon wash on strong beats.
    float horizon = exp(-abs(p.y + 0.25) * 6.5) * (0.18 + 0.28 * uBeat);
    col += mix(primaryCol, secondaryCol, 0.5 + 0.5 * sin(uTime * 0.5)) * horizon * haze;

    // Crossed upward scan beams from stage floor.
    float floorAmp = mix(0.08, 0.72, uParam1);
    for (float j = 0.0; j < 2.0; j++) {
        float side = j == 0.0 ? -1.0 : 1.0;
        vec2 origin = vec2(side * 1.35, -1.05);
        float ang = (side < 0.0 ? 0.65 : 2.49) + sin(uTime * 0.9 + j * 2.0) * floorAmp;
        float b = beam(p, origin, ang, width * 1.3);
        col += secondaryCol * b * (0.35 + haze * 0.85) * (0.45 + 0.30 * uMid);
    }

    col = col / (1.0 + col * 0.45);
    col *= clamp(1.16 - 0.26 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
