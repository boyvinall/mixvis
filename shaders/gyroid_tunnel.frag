#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Gyroid phase offset
uniform float uParam2; // Lattice wall thickness
uniform float uParam3; // Palette shift (cyan <-> magenta/gold)

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.08, 0.78, 1.00);
    vec3 coolB = vec3(0.12, 0.98, 0.62);
    vec3 midA  = vec3(0.92, 0.18, 0.88);
    vec3 midB  = vec3(0.18, 0.82, 1.00);
    vec3 warmA = vec3(1.00, 0.58, 0.12);
    vec3 warmB = vec3(1.00, 0.18, 0.34);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(6.2831853 * t));
}

// Smooth winding corridor center shared by the camera and SDF so ro never clips into walls.
vec2 pathCenter(float z) {
    return vec2(sin(z * 0.22) * 0.42, cos(z * 0.18) * 0.36);
}

float smax(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
    return mix(b, a, h) + k * h * (1.0 - h);
}

float map(vec3 p) {
    // Keep scale constant because p.z grows with uTime; uParam1 shifts a bounded phase offset.
    const float scale = 1.95;
    vec3 pp = p * scale;
    pp.xy += vec2(sin(uParam1 * 6.2831853), cos(uParam1 * 6.2831853)) * 0.55;
    float g = dot(sin(pp), cos(pp.zxy)) / scale;
    float thick = mix(0.035, 0.105, uParam2) + 0.008 * uBeat;
    float gyroid = abs(g) - thick;

    float rPath = length(p.xy - pathCenter(p.z));
    // Carve an open corridor down the middle so the camera is always in clear air.
    float innerCorridor = rPath - 0.52;
    float carved = smax(gyroid, -innerCorridor, 0.14);
    // Soft outer cylinder prevents rays from escaping into blank voids.
    float outerWall = 1.95 - rPath;
    return min(carved, outerWall);
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.0035, 0.0);
    return normalize(vec3(
        map(p + e.xyy) - map(p - e.xyy),
        map(p + e.yxy) - map(p - e.yxy),
        map(p + e.yyx) - map(p - e.yyx)
    ));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    float z = uTime * 1.15;
    vec3 ro = vec3(pathCenter(z), z);
    vec3 target = vec3(pathCenter(z + 2.2), z + 2.2);
    vec3 forward = normalize(target - ro);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    vec3 up = cross(forward, right);

    float roll = uTime * 0.14 + 0.05 * uMid;
    vec2 ruv = uv * rot(roll);
    vec3 rd = normalize(ruv.x * right + ruv.y * up + 1.32 * forward);

    float t = 0.05;
    float hitT = 0.0;
    bool hit = false;
    float glow = 0.0;
    for (int i = 0; i < 72; i++) {
        vec3 p = ro + rd * t;
        float d = map(p);
        glow += exp(-abs(d) * 14.0) * 0.024;
        if (d < 0.003) {
            hitT = t;
            hit = true;
            break;
        }
        t += max(d * 0.78, 0.015);
        if (t > 16.0) break;
    }

    vec3 fogCol = vec3(0.014, 0.012, 0.042);
    vec3 glowCol = palette(uTime * 0.08 + uParam3 * 0.1, uParam3);
    vec3 col = fogCol + glowCol * glow * (0.45 + 0.25 * uBeat);

    if (hit) {
        vec3 p = ro + rd * hitT;
        vec3 n = calcNormal(p);
        vec3 l = normalize(vec3(0.6, 0.8, -0.5));
        float diff = max(dot(n, l), 0.0);
        float rim = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.5);
        float spec = pow(max(dot(reflect(-l, n), -rd), 0.0), 20.0);
        // Subtle contour bands along depth highlight the curved gyroid topology.
        float bands = 0.78 + 0.22 * sin(p.z * 6.5 + hitT * 1.4);
        vec3 surfCol = palette(hitT * 0.14 + p.z * 0.09, uParam3) * bands;
        vec3 rimCol = mix(vec3(0.18, 0.95, 1.0), vec3(1.0, 0.58, 0.18), uParam3);
        vec3 surf = surfCol * (0.28 + 0.82 * diff)
                  + rimCol * rim * (0.75 + 0.30 * uHigh)
                  + vec3(0.92, 0.96, 1.0) * spec * (0.25 + 0.30 * uBeat);
        float fog = exp(-hitT * 0.17);
        col = mix(fogCol + glowCol * 0.08, surf, fog) + glowCol * glow * 0.30;
    }

    col = col / (1.0 + col * 0.44);
    col *= clamp(1.18 - 0.28 * dot(uv, uv), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
