#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Dot screen density
uniform float uParam2; // Gradient drift speed
uniform float uParam3; // Pop-art palette shift

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.54, 0.44, 0.48);
    vec3 b = vec3(0.46, 0.44, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.02, 0.28, 0.62);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float drift = mix(0.35, 3.2, uParam2);
    float t = uTime * drift;

    // Smooth undulating field behind the halftone screen.
    float field = 0.5 + 0.28 * sin(p.x * 2.2 + t)
                + 0.24 * cos(p.y * 2.5 - t * 0.85)
                + 0.22 * sin(length(p) * 3.4 - t * 1.15);
    field = clamp(field + 0.12 * uBass * sin(length(p) * 5.0 - uTime * 2.0), 0.08, 0.96);

    // Classic angled print halftone screen.
    float density = mix(12.0, 26.0, uParam1);
    vec2 rotP = rot(0.32) * p * density;
    vec2 cell = fract(rotP) - 0.5;
    float d = length(cell);

    float dotR = mix(0.10, 0.46, field) * (0.94 + 0.08 * uBeat);
    float mask = smoothstep(dotR + 0.06, dotR - 0.06, d);

    vec3 bgCol  = palette(uParam3 * 0.5 + 0.52) * 0.12 + vec3(0.03, 0.025, 0.045);
    vec3 dotCol = palette(uParam3 * 0.5 + field * 0.55 + length(p) * 0.18 + uTime * 0.05);

    vec3 col = mix(bgCol, dotCol * (0.95 + 0.22 * uMid), mask);

    // Subtle secondary CMY offset highlight halo on high energy.
    vec2 offsetCell = fract(rotP + vec2(0.08, -0.06)) - 0.5;
    float halo = smoothstep(dotR + 0.04, dotR - 0.04, length(offsetCell)) * (1.0 - mask);
    col += palette(uParam3 * 0.5 + 0.35) * halo * (0.28 + 0.25 * uHigh);

    col *= clamp(1.12 - 0.16 * dot(p, p), 0.42, 1.0);
    FragColor = vec4(col, 1.0);
}
