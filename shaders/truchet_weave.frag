#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Tile grid density
uniform float uParam2; // Flow pulse speed
uniform float uParam3; // Palette phase shift

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
}

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.42, 0.52);
    vec3 b = vec3(0.50, 0.48, 0.45);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.08, 0.36, 0.68);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    p.x *= aspect;

    // Gentle drift and subtle beat twist.
    p *= rot(uTime * 0.08 + 0.04 * sin(uTime * 0.35));
    p += vec2(uTime * 0.14, uTime * 0.09);

    float scale = mix(3.5, 8.0, uParam1);
    vec2 gp = p * scale;
    vec2 gv = fract(gp) - 0.5;
    vec2 id = floor(gp);

    float n = hash21(id);
    // Periodically flip a subset of tiles slowly.
    float flipPhase = floor(uTime * 0.25 + n * 4.0);
    if (hash21(id + flipPhase * 13.7) > 0.5) {
        gv.x = -gv.x;
    }

    float signCorner = (gv.x + gv.y > 0.0) ? 1.0 : -1.0;
    vec2 cUV = gv - signCorner * 0.5;
    float d = abs(length(cUV) - 0.5);
    float angle = atan(cUV.y, cUV.x);

    float width = 0.075 + 0.025 * uBass;
    float edge = smoothstep(width + 0.025, width - 0.015, d);
    float glow = exp(-d * (14.0 - 4.0 * uBeat)) * (0.45 + 0.65 * uBeat);

    float flowSpeed = mix(1.4, 4.2, uParam2);
    float checker = mod(id.x + id.y, 2.0) * 2.0 - 1.0;
    float wave = 0.5 + 0.5 * sin(angle * 4.0 * checker - uTime * flowSpeed + n * TAU);
    float pulse = pow(wave, 3.0);

    vec3 col = vec3(0.015, 0.015, 0.035);
    vec3 baseCol = palette(uParam3 * 0.5 + n * 0.5 + uTime * 0.06);
    vec3 accentCol = palette(uParam3 * 0.5 + 0.42 + uTime * 0.09);

    col += baseCol * glow * 0.72;
    col += mix(baseCol, accentCol, pulse) * edge * (0.35 + 0.95 * pulse * (0.5 + 0.6 * uMid));

    // Tiny specular highlight along tube centerline.
    float core = exp(-d * 48.0) * (0.4 + 0.8 * uHigh);
    col += vec3(0.88, 0.95, 1.0) * core * 0.65;

    // Subtle tile junction sparks.
    float junction = exp(-length(gv) * 18.0) * uHigh * 0.25;
    col += accentCol * junction;

    col = col / (1.0 + col * 0.35);
    FragColor = vec4(col, 1.0);
}
