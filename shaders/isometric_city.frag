#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // City grid scale
uniform float uParam2; // Flyover direction (0..1 -> 0..180 deg)
uniform float uParam3; // Neon district palette shift

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.42, 0.56);
    vec3 b = vec3(0.50, 0.45, 0.45);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.05, 0.38, 0.70);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Isometric projection matrix.
    float scale = mix(3.2, 6.2, uParam1);
    float angle = uParam2 * 3.14159265359;
    float speed = 0.85;
    vec2 dir = vec2(cos(angle), sin(angle));
    vec2 iso = mat2(1.0, -1.0, 0.5, 0.5) * p * scale;
    iso += dir * (uTime * speed);

    vec2 id = floor(iso);
    vec2 f = fract(iso);

    float rnd = hash21(id);
    float h = 0.25 + 0.75 * rnd * (0.65 + 0.35 * sin(uTime * 0.7 + rnd * TAU));
    float bMask = smoothstep(0.10, 0.14, f.x) * smoothstep(0.90, 0.86, f.x)
                * smoothstep(0.10, 0.14, f.y) * smoothstep(0.90, 0.86, f.y);

    // Rooftop neon trim + lit grid windows.
    vec2 edgeD = min(f, 1.0 - f);
    float roofRim = smoothstep(0.20, 0.11, min(edgeD.x, edgeD.y)) * bMask;
    float roofFill = bMask * (1.0 - roofRim);

    vec2 winUV = fract(f * vec2(5.0, 4.0));
    float win = step(0.32, winUV.x) * step(0.32, winUV.y) * step(0.55, hash21(floor(f * vec2(5.0, 4.0)) + id * 3.1));

    vec3 neon = palette(uParam3 * 0.5 + rnd * 0.55 + uTime * 0.05);
    vec3 col = vec3(0.02, 0.02, 0.055);

    // Street grid glow.
    float street = smoothstep(0.08, 0.01, min(edgeD.x, edgeD.y));
    col += palette(uParam3 * 0.5 + 0.45) * street * (0.18 + 0.22 * uMid);

    // Extruded rooftop shading.
    col += mix(vec3(0.05, 0.06, 0.14), neon * 0.35, h) * roofFill;
    col += neon * roofRim * (0.55 + 0.75 * uBeat * step(0.45, rnd) + 0.35 * uBass);
    col += mix(neon, vec3(1.0, 0.96, 0.88), 0.5) * win * roofFill * (0.35 + 0.45 * uHigh);

    // Diagonal cyber-rain streaks.
    vec2 rUV = p * vec2(18.0, 6.0) + vec2(uTime * 1.6, uTime * 6.5);
    float rain = smoothstep(0.92, 0.99, fract(rUV.y + hash21(floor(vec2(rUV.x, 0.0))) * 8.0))
               * smoothstep(0.18, 0.0, abs(fract(rUV.x) - 0.5));
    col += vec3(0.55, 0.85, 1.0) * rain * (0.14 + 0.25 * uHigh);

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.14 - 0.20 * dot(p, p), 0.28, 1.0);
    FragColor = vec4(col, 1.0);
}
