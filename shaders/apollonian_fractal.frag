#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Fractal folding scale
uniform float uParam2; // Lattice drift speed
uniform float uParam3; // Palette shift

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.42, 0.58);
    vec3 b = vec3(0.48, 0.45, 0.40);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.15, 0.42, 0.78);
    return a + b * cos(6.2831853 * (c * t + d));
}

float map(vec3 p) {
    float scale = 1.0;
    float foldConst = 1.05 + 0.35 * uParam1 + 0.12 * uBass;
    for (int i = 0; i < 6; i++) {
        p = -1.0 + 2.0 * fract(0.5 * p + 0.5);
        float r2 = max(dot(p, p), 0.05);
        float k = foldConst / r2;
        p *= k;
        scale *= k;
    }
    return (0.25 * abs(p.y) - 0.02) / scale;
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    float spd = 0.25 + 0.35 * uParam2;
    vec3 ro = vec3(uTime * spd, sin(uTime * 0.22) * 0.35, uTime * spd * 1.15);
    vec3 rd = normalize(vec3(uv, 1.4));
    rd.xz *= rot(sin(uTime * 0.18) * 0.45);
    rd.xy *= rot(uTime * 0.12 + 0.18 * uMid);

    float t = 0.0;
    float glow = 0.0;
    float steps = 0.0;
    for (int i = 0; i < 48; i++) {
        vec3 p = ro + rd * t;
        float d = map(p);
        glow += exp(-d * 18.0) * 0.028;
        if (d < 0.0025 || t > 8.0) {
            steps = float(i) / 48.0;
            break;
        }
        t += max(d * 0.85, 0.008);
        steps = float(i) / 48.0;
    }

    vec3 colA = palette(t * 0.28 + uParam3 * 0.5 + uTime * 0.06);
    vec3 colB = palette(steps * 1.2 + uParam3 * 0.5 + 0.45 + 0.2 * uHigh);
    vec3 col = mix(vec3(0.015, 0.01, 0.04), colA, (1.0 - steps) * 0.85);
    col += colB * glow * (0.48 + 0.65 * uBeat);

    // Subtle specular shimmer along deep folds.
    col += vec3(0.85, 0.92, 1.0) * pow(1.0 - steps, 5.0) * (0.18 + 0.35 * uHigh);

    col = col / (1.0 + col * 0.45);
    col *= clamp(1.18 - 0.32 * dot(uv, uv), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
