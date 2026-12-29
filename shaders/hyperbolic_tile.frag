#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Hyperbolic ring density
uniform float uParam2; // Rotation & breathing speed
uniform float uParam3; // Palette shift

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.46, 0.44, 0.54);
    vec3 b = vec3(0.48, 0.46, 0.42);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.10, 0.38, 0.72);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float spin = mix(0.08, 0.28, uParam2);
    p *= rot(uTime * spin);

    float r = length(p);
    // Poincaré disk boundary radius.
    float diskR = 0.88 + 0.03 * uBass;
    float inDisk = smoothstep(diskR + 0.015, diskR - 0.015, r);

    // Conformally map disk interior into hyperbolic coordinates via circle inversions.
    vec2 z = p / diskR;
    float zr = min(length(z), 0.995);
    z *= (1.0 + 0.14 * sin(uTime * 0.45));

    float foldCount = 0.0;
    float density = mix(0.55, 0.88, uParam1);
    for (int i = 0; i < 6; i++) {
        z = abs(z);
        if (z.x < z.y) z = z.yx;
        // Circle inversion against a hyperbolic geodesic arc.
        vec2 c = vec2(1.0 + density * 0.35, 0.0);
        float cr2 = density * density;
        vec2 dz = z - c;
        float d2 = dot(dz, dz);
        if (d2 < cr2) {
            z = c + dz * (cr2 / max(d2, 0.001));
            foldCount += 1.0;
        }
        z *= rot(0.26);
    }

    float tilePattern = abs(sin(z.x * 6.0)) * abs(sin(z.y * 6.0));
    float lines = smoothstep(0.18, 0.02, tilePattern);
    float depth = 1.0 - zr * zr;

    vec3 baseCol = palette(uParam3 + foldCount * 0.16 + zr * 0.5 + uTime * 0.05);
    vec3 edgeCol = palette(uParam3 + 0.48 + zr * 0.3 - uTime * 0.04);

    vec3 col = vec3(0.015, 0.012, 0.032);
    col += mix(baseCol * 0.28, edgeCol * 1.15, lines) * inDisk * (0.65 + 0.55 * depth) * (0.75 + 0.35 * uMid);

    // Luminous Poincaré disk horizon ring.
    float rim = exp(-abs(r - diskR) * 42.0) * (0.75 + 0.5 * uBeat + 0.25 * uHigh);
    col += mix(edgeCol, vec3(0.95, 0.98, 1.0), 0.45) * rim;

    col = col / (1.0 + col * 0.40);
    FragColor = vec4(col, 1.0);
}
