#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Nebula warp intensity
uniform float uParam2; // Aurora curtain height / spread
uniform float uParam3; // Color balance (emerald <-> violet)

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = m * p * 2.03 + vec2(1.7, 9.2);
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float t = uTime * 0.16;

    // Deep cosmic sky base.
    vec3 col = mix(vec3(0.015, 0.025, 0.07), vec3(0.05, 0.015, 0.09), smoothstep(-1.0, 1.0, p.y));

    // Subtle twinkling stars.
    vec2 sg = vUV * vec2(140.0, 80.0);
    vec2 sid = floor(sg);
    vec2 sf = fract(sg) - 0.5;
    float sh = hash(sid);
    if (sh > 0.965) {
        float twinkle = 0.5 + 0.5 * sin(uTime * (2.0 + 4.0 * sh) + sh * 40.0);
        float star = exp(-dot(sf, sf) * 65.0) * (0.4 + 0.6 * twinkle);
        col += vec3(0.85, 0.92, 1.0) * star * (0.55 + 0.45 * uHigh);
    }

    // Domain-warped nebula clouds.
    vec2 q = vec2(
        fbm(p * 1.4 + vec2(t, -t * 0.6)),
        fbm(p * 1.4 + vec2(-t * 0.8, t * 0.5) + vec2(5.2, 1.3))
    );
    float neb = fbm(p * 1.6 + (1.2 + 1.4 * uParam1) * q + vec2(uMid * 0.35, t * 0.4));
    vec3 nebCol = mix(vec3(0.18, 0.04, 0.38), vec3(0.05, 0.42, 0.62), smoothstep(0.25, 0.8, neb));
    col += nebCol * smoothstep(0.28, 0.92, neb) * (0.45 + 0.35 * uBass);

    // Flowing aurora curtains.
    for (float i = 0.0; i < 3.0; i++) {
        float fi = i + 1.0;
        float wave = sin(p.x * (1.5 + 0.4 * fi) + uTime * (0.35 + 0.12 * fi) + q.x * 3.0);
        float yOff = wave * (0.14 + 0.20 * uParam2 + 0.08 * uMid) + (i - 1.0) * 0.24;
        float dist = abs(p.y - yOff);
        float curtain = exp(-dist * (5.5 - 1.6 * uBass)) * smoothstep(-0.35, 0.65, fbm(vec2(p.x * 2.2 + t * fi, p.y * 0.9 - t)));
        vec3 aCol = mix(vec3(0.08, 0.95, 0.65), vec3(0.75, 0.22, 1.0), clamp(i / 2.0 + (uParam3 - 0.5) * 0.7 + 0.2 * sin(uTime * 0.25 + p.x), 0.0, 1.0));
        col += aCol * curtain * (0.38 + 0.42 * uBeat * (0.6 + 0.2 * i));
    }

    col = col / (1.0 + col * 0.4);
    col *= clamp(1.18 - 0.28 * dot(p, p), 0.2, 1.0);
    FragColor = vec4(col, 1.0);
}
