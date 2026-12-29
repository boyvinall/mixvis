#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Pane density scale
uniform float uParam2; // Sunlight drift speed
uniform float uParam3; // Glass palette shift

const float TAU = 6.28318530718;

vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
}

vec3 palette(float t) {
    vec3 a = vec3(0.46, 0.40, 0.50);
    vec3 b = vec3(0.48, 0.46, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.08, 0.32, 0.64);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float scale = mix(3.2, 6.8, uParam1);
    vec2 uv = p * scale;
    vec2 n = floor(uv);
    vec2 f = fract(uv);

    float md1 = 8.0, md2 = 8.0;
    vec2 cellID = vec2(0.0);
    vec2 mr1 = vec2(0.0);

    for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash22(n + g);
            o = 0.5 + 0.35 * sin(uTime * 0.22 + TAU * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md1) {
                md2 = md1;
                md1 = d;
                mr1 = r;
                cellID = n + g;
            } else if (d < md2) {
                md2 = d;
            }
        }
    }

    float edge = sqrt(md2) - sqrt(md1);
    float leadLine = smoothstep(0.035, 0.085, edge);

    float rnd = hash22(cellID).x;
    vec3 glassCol = palette(uParam3 + rnd * 0.72 + uTime * 0.04);

    // Backlit cathedral sunlight sweep moving gently across panes.
    float drift = mix(0.2, 0.65, uParam2);
    vec2 sunPos = vec2(sin(uTime * drift), cos(uTime * drift * 0.7)) * 0.7;
    float sunLight = 0.48 + 0.75 * exp(-length(p - sunPos) * 1.15);

    // Subtle internal frosted-glass bevel gradient.
    float bevel = 0.75 + 0.25 * clamp(edge * 2.2, 0.0, 1.0);
    float shimmer = 0.92 + 0.08 * sin(length(mr1) * 12.0 - uTime * 0.6 + rnd * TAU);
    vec3 col = glassCol * sunLight * bevel * shimmer * (0.75 + 0.25 * uMid + 0.18 * uHigh);

    // Lead came borders with subtle metallic glint on beat.
    vec3 leadCol = vec3(0.02, 0.02, 0.03) + glassCol * 0.12 * uBeat;
    col = mix(leadCol, col, leadLine);

    // Gentle rose-window vignette.
    col *= clamp(1.15 - 0.22 * dot(p, p), 0.35, 1.0);
    col = col / (1.0 + col * 0.38);
    FragColor = vec4(col, 1.0);
}
