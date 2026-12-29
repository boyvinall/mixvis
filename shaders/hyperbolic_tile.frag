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

const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.06, 0.82, 0.96);
    vec3 coolB = vec3(0.10, 0.96, 0.56);
    vec3 midA  = vec3(0.90, 0.18, 0.88);
    vec3 midB  = vec3(0.28, 0.52, 1.00);
    vec3 warmA = vec3(1.00, 0.62, 0.12);
    vec3 warmB = vec3(1.00, 0.18, 0.28);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, t);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float spin = mix(0.08, 0.85, uParam2);
    float breath = 1.0 + 0.08 * sin(uTime * (0.45 + spin * 0.9));
    float r = length(p);

    // Poincaré disk radius with subtle bass pulse.
    float diskR = 0.88 + 0.02 * uBass;
    float inDisk = smoothstep(diskR + 0.012, diskR - 0.012, r);

    // Normalized disk coordinate rotated cleanly.
    vec2 z = (rot(uTime * spin) * p) / diskR;
    float zr = length(z);

    // Exact orthogonal geodesic circle parameters for Escher-like {n, q} reflection tiling.
    float n = 6.0;
    float angStep = PI / n;
    // Higher uParam1 pushes the inversion circle closer, creating denser nested hyperbolic rings.
    float q = mix(3.6, 6.2, uParam1);
    float invAngle = PI / q;
    float cDist = cos(invAngle) / sqrt(max(cos(invAngle) * cos(invAngle) - sin(angStep) * sin(angStep), 0.02));
    float cRad = sqrt(max(cDist * cDist - 1.0, 0.02));
    vec2 cCenter = vec2(cDist, 0.0);

    float folds = 0.0;
    float edgeDist = 10.0;
    float jacobian = 1.0;
    float innerDist = 10.0;
    z *= mix(0.92, 1.06, 0.5 + 0.5 * (breath - 1.0) * 12.0);

    for (int i = 0; i < 16; i++) {
        // Mirror across the wedge boundaries of the n-gon fundamental domain.
        float a = atan(z.y, z.x);
        a = mod(a + angStep, 2.0 * angStep) - angStep;
        float distZ = length(z);
        z = vec2(cos(a), abs(sin(a))) * distZ;

        // Conformal-scaled distance to radial mirror edge keeps line width uniform.
        edgeDist = min(edgeDist, abs(z.y) / jacobian);

        // Orthogonal circle inversion against the hyperbolic geodesic arc.
        vec2 dz = z - cCenter;
        float d2 = dot(dz, dz);
        float d = sqrt(d2);
        float dC = abs(d - cRad);
        edgeDist = min(edgeDist, dC / jacobian);
        // Track subtle inner jewel highlight per tile.
        innerDist = min(innerDist, d / max(cRad, 0.001));

        if (d2 < cRad * cRad) {
            float k = (cRad * cRad) / max(d2, 0.0005);
            z = cCenter + dz * k;
            jacobian *= k;
            folds += 1.0;
        }
    }

    // Crisp uniform anti-aliased tile fills and glowing geodesic borders.
    float parity = mod(folds, 2.0);
    float fw = max(fwidth(edgeDist), 0.0018);
    float border = smoothstep(0.011 + fw, 0.003, edgeDist);
    float glow = exp(-edgeDist * 55.0);
    float jewel = smoothstep(0.85, 0.15, innerDist);
    float radialFade = smoothstep(1.02, 0.12, zr);

    vec3 tileA = palette(0.18 + 0.12 * sin(zr * 4.0 + uTime * 0.4), uParam3);
    vec3 tileB = palette(0.78 + 0.12 * cos(zr * 3.0 - uTime * 0.35), uParam3);
    vec3 edgeCol = mix(palette(0.5, uParam3), vec3(1.0, 0.98, 0.92), 0.50);

    vec3 fill = mix(tileA * (0.20 + 0.32 * jewel), tileB * (0.48 + 0.42 * jewel), parity)
              * (0.42 + 0.58 * radialFade);
    // Subtle matching outer aura behind the Poincaré disk.
    vec3 aura = palette(0.5, uParam3) * exp(-max(r - diskR, 0.0) * 4.5) * 0.22;
    vec3 col = vec3(0.010, 0.010, 0.024) + aura;
    col += (fill + edgeCol * (border * 0.95 + glow * (0.32 + 0.18 * uMid))) * inDisk;

    // Luminous Poincaré disk boundary ring.
    float rim = exp(-abs(r - diskR) * 52.0) * (0.80 + 0.22 * uBeat + 0.16 * uHigh);
    col += mix(edgeCol, vec3(0.96, 0.98, 1.0), 0.55) * rim;

    col = col / (1.0 + col * 0.36);
    FragColor = vec4(col, 1.0);
}
