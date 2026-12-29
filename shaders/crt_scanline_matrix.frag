#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // CRT barrel curvature
uniform float uParam2; // Chromatic split strength
uniform float uParam3; // Phosphor palette shift

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

vec3 palette(float t) {
    vec3 a = vec3(0.42, 0.45, 0.50);
    vec3 b = vec3(0.55, 0.45, 0.48);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.02, 0.35, 0.65);
    return a + b * cos(TAU * (c * t + d));
}

vec3 scenePattern(vec2 uv) {
    vec2 p = uv * 2.0 - 1.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    p.x *= aspect;

    // Perspective phosphor matrix tunnel.
    float r = max(length(p), 0.04);
    float a = atan(p.y, p.x);
    vec2 tuv = vec2(a / TAU * 8.0, 1.2 / r + uTime * 1.2 + 0.18 * uBass);

    vec2 cell = fract(tuv) - 0.5;
    float grid = smoothstep(0.44, 0.38, abs(cell.x)) * smoothstep(0.44, 0.38, abs(cell.y));
    float border = smoothstep(0.36, 0.48, max(abs(cell.x), abs(cell.y)));

    float wave = 0.5 + 0.5 * sin(tuv.y * 2.4 - uTime * 3.0 + tuv.x * 1.1);
    vec3 col = palette(uParam3 * 0.5 + tuv.y * 0.14 + uTime * 0.08) * border * (0.45 + 0.9 * wave);
    col += palette(uParam3 * 0.5 + 0.55 + hash21(floor(tuv)) * 0.4) * grid * pow(wave, 3.0) * (0.3 + 0.7 * uMid);

    float depthFade = smoothstep(0.05, 0.55, r);
    // Bright phosphor core.
    float core = exp(-r * (6.5 - 2.0 * uBeat)) * (0.55 + 0.85 * uBeat);
    col = col * depthFade + vec3(0.95, 0.9, 1.0) * core;
    return col;
}

vec2 barrelDistort(vec2 uv, float k) {
    vec2 c = uv * 2.0 - 1.0;
    c *= 1.0 + k * dot(c, c);
    return c * 0.5 + 0.5;
}

void main() {
    float k = mix(0.06, 0.30, uParam1) + 0.05 * uBeat;
    vec2 cuv = barrelDistort(vUV, k);

    // Mask out pixels outside curved CRT tube.
    float inside = step(0.0, cuv.x) * step(cuv.x, 1.0) * step(0.0, cuv.y) * step(cuv.y, 1.0);

    // Edge-weighted RGB chromatic aberration.
    vec2 dir = cuv - 0.5;
    float split = mix(0.004, 0.022, uParam2) * (0.75 + 0.45 * uBeat) * length(dir);
    vec3 col;
    col.r = scenePattern(cuv + dir * split).r;
    col.g = scenePattern(cuv).g;
    col.b = scenePattern(cuv - dir * split).b;

    // Horizontal scanlines + subtle aperture grille shadow mask.
    float scan = 0.76 + 0.24 * sin(cuv.y * uResolution.y * 1.45);
    float maskX = mod(gl_FragCoord.x, 3.0);
    vec3 grille = vec3(
        0.88 + 0.12 * smoothstep(0.0, 1.0, 1.0 - abs(maskX - 0.5)),
        0.88 + 0.12 * smoothstep(0.0, 1.0, 1.0 - abs(maskX - 1.5)),
        0.88 + 0.12 * smoothstep(0.0, 1.0, 1.0 - abs(maskX - 2.5))
    );

    // Subtle analog flicker/static speckle.
    float snow = (hash21(floor(cuv * uResolution * 0.5) + fract(uTime * 17.0)) - 0.5) * 0.045 * (0.4 + uHigh);
    col = (col + snow) * scan * grille;

    // Tube bevel vignette.
    vec2 v = cuv * 2.0 - 1.0;
    float tube = smoothstep(1.35, 0.45, dot(v * v, v * v) * 0.6 + dot(v, v) * 0.35);
    col *= tube * inside;

    col = col / (1.0 + col * 0.38);
    FragColor = vec4(col, 1.0);
}
