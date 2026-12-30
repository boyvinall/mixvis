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
    vec3 a = vec3(0.42, 0.40, 0.54);
    vec3 b = vec3(0.50, 0.46, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.15, 0.42, 0.78);
    return a + b * cos(6.2831853 * (c * t + d));
}

// Smooth winding corridor center so the camera never clips into solid geometry.
vec2 tunnelPath(float z) {
    return vec2(sin(z * 0.35) * 0.45, cos(z * 0.28) * 0.32);
}

// Smooth maximum (used to carve the corridor out of the fractal with soft edges).
float smax(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
    return mix(b, a, h) + k * h * (1.0 - h);
}

// Returns vec2(distance, orbitTrap) for coloring recursive fractal folds.
vec2 mapTrap(vec3 p) {
    vec2 center = tunnelPath(p.z);
    float corridor = length(p.xy - center) - 0.34;

    float scale = 1.0;
    float foldConst = 1.10 + 0.35 * uParam1 + 0.12 * uBass;
    float trap = 1e5;
    vec3 q = p;
    for (int i = 0; i < 5; i++) {
        q = -1.0 + 2.0 * fract(0.5 * q + 0.5);
        float r2 = max(dot(q, q), 0.06);
        float k = foldConst / r2;
        q *= k;
        scale *= k;
        trap = min(trap, r2);
    }

    // Bold sculptural Apollonian archways & nested spheres (readable without noisy filigree).
    float fractal = (0.25 * abs(q.y) - 0.018) / scale;
    // Carve the corridor cleanly so walls frame the entire viewport without flat blobs.
    float d = smax(fractal, -corridor, 0.08);
    return vec2(d, trap);
}

float map(vec3 p) {
    return mapTrap(p).x;
}

vec3 calcNormal(vec3 p) {
    float e = 0.0018;
    vec2 h = vec2(e, -e);
    return normalize(
        h.xyy * map(p + h.xyy) +
        h.yyx * map(p + h.yyx) +
        h.yxy * map(p + h.yxy) +
        h.xxx * map(p + h.xxx)
    );
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    // Keep uTime multiplier constant so uParam2 drift never causes rapid jitter at large uTime.
    float z = uTime * 0.72 + uParam2 * 0.85;
    vec3 ro = vec3(tunnelPath(z), z);

    // Look slightly ahead along the winding corridor so fractal walls frame the view.
    vec3 target = vec3(tunnelPath(z + 1.3), z + 1.3);
    vec3 forward = normalize(target - ro);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    vec3 up = cross(forward, right);

    float roll = uTime * 0.14 + 0.22 * sin(uTime * 0.21) + 0.16 * uMid;
    vec2 ruv = uv * rot(roll);
    vec3 rd = normalize(ruv.x * right + ruv.y * up + 1.35 * forward);

    float t = 0.02;
    float glow = 0.0;
    float trap = 1.0;
    float steps = 0.0;
    bool hit = false;
    const int MAX_STEPS = 84;
    const float MAX_T = 10.0;

    for (int i = 0; i < MAX_STEPS; i++) {
        vec3 p = ro + rd * t;
        vec2 res = mapTrap(p);
        float d = res.x;
        // Smooth edge glow along bold archways.
        glow += exp(-abs(d) * 32.0) * 0.022;
        float eps = 0.0018 + t * 0.0006;
        if (d < eps) {
            trap = res.y;
            steps = float(i) / float(MAX_STEPS);
            hit = true;
            break;
        }
        if (t > MAX_T) {
            steps = 1.0;
            break;
        }
        t += max(d * 0.80, 0.0025);
    }

    vec3 bgCol = vec3(0.012, 0.008, 0.032);
    vec3 col = bgCol;

    if (hit) {
        vec3 p = ro + rd * t;
        vec3 n = calcNormal(p);
        vec3 lightDir = normalize(vec3(0.5, 0.7, -0.4));
        vec3 viewDir = -rd;
        vec3 halfVec = normalize(lightDir + viewDir);

        float diff = max(dot(n, lightDir), 0.0);
        float rim = pow(clamp(1.0 - max(dot(n, viewDir), 0.0), 0.0, 1.0), 2.5);
        float spec = pow(max(dot(n, halfVec), 0.0), 24.0);
        float ao = clamp(1.0 - steps * 0.92, 0.18, 1.0);

        // Orbit-trap coloring highlights every recursive level cleanly.
        float colorIdx = trap * 1.65 + t * 0.16 + uParam3 * 0.55 + uTime * 0.05;
        vec3 surfCol = palette(colorIdx);
        vec3 rimCol = palette(colorIdx + 0.35 + 0.18 * uHigh);

        col = surfCol * (0.30 + 1.05 * diff) * ao;
        col += rimCol * rim * (0.72 + 0.65 * uBeat);
        col += vec3(0.90, 0.95, 1.0) * spec * (0.38 + 0.50 * uHigh) * ao;
    }

    // Add tight glowing filigree along rays that graze fractal edges.
    vec3 glowCol = palette(t * 0.22 + uParam3 * 0.55 + 0.42 + 0.15 * uHigh);
    col += glowCol * glow * (0.55 + 0.70 * uBeat);

    // Atmospheric depth fog keeps distant corridors separated from foreground arches.
    float fog = 1.0 - exp(-t * 0.16);
    col = mix(col, bgCol + glowCol * 0.10, fog);

    col *= 1.32;
    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.26 * dot(uv, uv), 0.24, 1.0);
    FragColor = vec4(col, 1.0);
}
