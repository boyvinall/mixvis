#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Caustic cell scale
uniform float uParam2; // God ray intensity
uniform float uParam3; // Water tint (deep teal <-> electric indigo)

vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453123);
}

float voronoiCaustic(vec2 uv, float speed) {
    vec2 ip = floor(uv);
    vec2 fp = fract(uv);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 off = vec2(float(x), float(y));
            vec2 h = hash22(ip + off);
            vec2 pt = off + 0.5 + 0.40 * sin(uTime * speed + 6.28318 * h);
            float d = length(pt - fp);
            if (d < d1) {
                d2 = d1;
                d1 = d;
            } else if (d < d2) {
                d2 = d;
            }
        }
    }
    return pow(clamp(1.0 - (d2 - d1) * 1.9, 0.0, 1.0), 4.0);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Deep ocean gradient.
    vec3 deepA = mix(vec3(0.01, 0.05, 0.12), vec3(0.03, 0.02, 0.14), uParam3);
    vec3 deepB = mix(vec3(0.02, 0.22, 0.34), vec3(0.12, 0.06, 0.34), uParam3);
    vec3 col = mix(deepA, deepB, smoothstep(-1.0, 1.0, p.y));

    // Dual-layer Voronoi interference caustics.
    float scale = 3.2 + 2.8 * uParam1 + 0.4 * uBass;
    float c1 = voronoiCaustic(p * scale + vec2(uTime * 0.12, -uTime * 0.08), 0.55);
    float c2 = voronoiCaustic(p * (scale * 1.35) - vec2(uTime * 0.10, uTime * 0.14), 0.70);
    float caustic = (c1 + c2 * 0.85) * (0.45 + 0.55 * smoothstep(-0.9, 0.85, p.y));

    vec3 causticCol = mix(vec3(0.20, 0.92, 0.96), vec3(0.55, 0.48, 1.0), uParam3);
    col += causticCol * caustic * (0.55 + 0.35 * uMid + 0.28 * uBeat);

    // Soft diagonal god rays streaming from above.
    float rayCoord = p.x * 2.2 - p.y * 0.9 + sin(uTime * 0.25 + p.y) * 0.25;
    float rays = pow(max(0.0, sin(rayCoord * 3.8 + uTime * 0.4)), 4.0);
    rays *= smoothstep(-0.5, 1.0, p.y);
    col += mix(vec3(0.35, 0.95, 1.0), vec3(0.75, 0.62, 1.0), uParam3) * rays * (0.18 + 0.28 * uParam2 + 0.22 * uHigh);

    col = col / (1.0 + col * 0.38);
    col *= clamp(1.18 - 0.26 * dot(p, p), 0.2, 1.0);
    FragColor = vec4(col, 1.0);
}
