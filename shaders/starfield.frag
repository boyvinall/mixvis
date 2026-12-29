#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Warp speed multiplier
uniform float uParam2; // Camera roll rate
uniform float uParam3; // Streak intensity

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 starLayer(vec2 uv, float depth, float speed) {
    vec3 col = vec3(0.0);
    vec2 gv = fract(uv) - 0.5;
    vec2 id = floor(uv);

    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 off = vec2(float(x), float(y));
            float n = hash21(id + off);
            vec2 starPos = off + vec2(n - 0.5, fract(n * 34.0) - 0.5) * 0.85;
            float d = length(gv - starPos);

            float size = fract(n * 345.32) * (0.045 + 0.010 * uBeat);
            float star = size / max(d, 0.004);
            float flare = max(0.0, 1.0 - abs((gv.x - starPos.x) * (gv.y - starPos.y) * 900.0));
            star += flare * 0.28 * uHigh * smoothstep(0.65, 1.0, fract(n * 91.7));

            vec3 starCol = mix(vec3(0.55, 0.80, 1.0), vec3(1.0, 0.58, 0.92), fract(n * 17.3));
            float twinkle = 0.72 + 0.28 * sin(uTime * 3.0 + n * 40.0);
            col += starCol * star * twinkle * smoothstep(0.95, 0.15, d);
        }
    }
    return col * depth * speed;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    p *= rot(uTime * (0.04 + 0.14 * uParam2) + 0.15 * sin(uTime * 0.22));
    float r = length(p);

    vec3 col = vec3(0.01, 0.012, 0.032);
    float speed = 0.28 + 0.42 * uParam1;

    for (float i = 0.0; i < 4.0; i++) {
        float depth = fract(i * 0.25 + uTime * speed * 0.22);
        float scale = mix(16.0, 0.65, depth);
        float fade = depth * smoothstep(1.0, 0.72, depth);
        vec2 uv = p * scale + i * 23.4;
        col += starLayer(uv, fade, 0.72 + 0.22 * uMid);
    }

    // Smooth hyperspace radial warp streaks.
    float ang = atan(p.y, p.x);
    float streakBase = hash21(vec2(floor(ang * 42.0), 1.7));
    float streakPulse = 0.5 + 0.5 * sin(r * 6.0 - uTime * (1.8 + 1.4 * uParam1) + streakBase * 6.28318);
    float streak = smoothstep(0.84, 1.0, streakBase) * smoothstep(0.35, 0.95, streakPulse) * smoothstep(0.18, 0.95, r);
    col += mix(vec3(0.25, 0.82, 1.0), vec3(1.0, 0.35, 0.85), streakBase) * streak * (0.12 + 0.55 * uParam3 + 0.22 * uBeat) * r;

    // Central warp glow.
    col += vec3(0.35, 0.65, 1.0) * exp(-r * 6.5) * (0.22 + 0.22 * uBeat);

    col = col / (1.0 + col * 0.45);
    col *= clamp(1.18 - 0.28 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
