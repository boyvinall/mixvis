#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Domain warp swirl intensity
uniform float uParam2; // Iridescent thin-film frequency
uniform float uParam3; // Base spectrum phase shift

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

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = m * p * 2.02 + vec2(3.1, 1.7);
        a *= 0.5;
    }
    return v;
}

float height(vec2 p) {
    float t = uTime * 0.14;
    float warp = 1.2 + 1.8 * uParam1 + 0.05 * uBass;
    vec2 q = vec2(
        fbm(p + vec2(t, 0.0)),
        fbm(p + vec2(-t * 0.8, t * 0.6) + vec2(4.2, 1.9))
    );
    vec2 r = vec2(
        fbm(p + warp * q + vec2(1.7, 9.2) + t * 0.4),
        fbm(p + warp * q + vec2(8.3, 2.8) - t * 0.3)
    );
    return fbm(p + (1.2 + 0.06 * uMid) * r);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    vec2 uv = p * 1.45;
    float e = 0.015;
    float h = height(uv);
    float hx = height(uv + vec2(e, 0.0));
    float hy = height(uv + vec2(0.0, e));

    vec3 n = normalize(vec3((h - hx) / e * 0.35, (h - hy) / e * 0.35, 1.0));
    vec3 v = vec3(0.0, 0.0, 1.0);
    vec3 l1 = normalize(vec3(0.6, 0.8, 0.9));
    vec3 l2 = normalize(vec3(-0.7, -0.4, 0.7));

    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fresnel = pow(1.0 - ndv, 2.6);
    float spec1 = pow(max(dot(reflect(-l1, n), v), 0.0), 28.0);
    float spec2 = pow(max(dot(reflect(-l2, n), v), 0.0), 16.0);

    // Thin-film oil-slick iridescence (0..pi avoids wrap where 0.0 == 1.0).
    float filmFreq = 5.5 + 6.5 * uParam2;
    vec3 irid = 0.5 + 0.5 * cos(filmFreq * (h + ndv * 0.55) + uParam3 * 3.14159 + vec3(0.0, 2.09, 4.18));

    vec3 col = mix(vec3(0.04, 0.05, 0.09), irid * 0.82, 0.45 + 0.45 * fresnel);
    col += irid * spec2 * (0.45 + 0.25 * uHigh);
    col += vec3(0.95, 0.97, 1.0) * spec1 * (0.55 + 0.25 * uBeat);

    col = col / (1.0 + col * 0.38);
    col *= clamp(1.18 - 0.28 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
