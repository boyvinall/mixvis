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

// Complex division (a / b) for smooth Möbius translations inside the Poincaré disk.
vec2 cdiv(vec2 a, vec2 b) {
    return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / max(dot(b, b), 1e-6);
}

// Hyperbolic Möbius translation moving the tiling origin smoothly around inside the disk.
vec2 mobiusShift(vec2 z, vec2 c) {
    vec2 num = z - c;
    vec2 den = vec2(1.0 - (c.x * z.x + c.y * z.y), -(c.x * z.y - c.y * z.x));
    return cdiv(num, den);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Keep uTime multipliers constant so uParam2 drift never causes wild spinning at large uTime.
    float breathAmt = mix(0.03, 0.11, uParam2);
    float breath = 1.0 + breathAmt * sin(uTime * 0.65);
    float r = length(p);

    // Slightly larger Poincaré disk with subtle bass pulse.
    float diskR = 0.94 + 0.025 * uBass;
    float inDisk = smoothstep(diskR + 0.014, diskR - 0.014, r);

    // Normalized disk coordinate rotated cleanly with smooth Möbius hyperbolic drift.
    vec2 z = (rot(uTime * 0.22 + uParam2 * 0.8) * p) / diskR;
    vec2 mobiusC = vec2(sin(uTime * 0.31), cos(uTime * 0.23)) * (0.28 + 0.10 * sin(uTime * 0.17));
    z = mobiusShift(z, mobiusC);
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
    float glow = exp(-edgeDist * 48.0);
    float jewel = smoothstep(0.85, 0.12, innerDist);
    float radialFade = smoothstep(1.04, 0.10, zr);

    // Outward-traveling beat wave cascades across nested hyperbolic tile layers.
    float cascade = 0.5 + 0.5 * sin(folds * 0.9 - uTime * 3.2 + zr * 4.5);
    float depthHue = fract(folds * 0.11 + uTime * 0.06);

    vec3 tileA = palette(fract(0.18 + depthHue * 0.55 + 0.12 * sin(zr * 4.0 + uTime * 0.4)), uParam3);
    vec3 tileB = palette(fract(0.72 - depthHue * 0.45 + 0.12 * cos(zr * 3.0 - uTime * 0.35)), uParam3);
    vec3 edgeCol = mix(palette(0.5 + 0.15 * sin(uTime * 0.3 + folds * 0.3), uParam3), vec3(1.0, 0.98, 0.92), 0.46);

    vec3 fill = mix(tileA * (0.24 + 0.42 * jewel), tileB * (0.48 + 0.46 * jewel), parity)
              * (0.48 + 0.52 * radialFade)
              * (0.78 + 0.45 * cascade * (0.4 + 0.8 * uBeat));

    // Ambient radiating geometric echo backdrop outside the disk so corners feel alive.
    float bgAng = atan(p.y, p.x) + uTime * 0.08;
    float bgRays = pow(0.5 + 0.5 * cos(bgAng * 12.0), 6.0) * exp(-max(r - diskR, 0.0) * 2.2);
    float bgRing = exp(-abs(r - (diskR + 0.18 + 0.04 * sin(uTime * 0.8))) * 28.0) * 0.35;
    vec3 aura = palette(0.5 + 0.15 * sin(bgAng * 2.0), uParam3)
              * (exp(-max(r - diskR, 0.0) * 3.2) * 0.32 + bgRays * (0.22 + 0.25 * uMid) + bgRing);

    vec3 col = vec3(0.012, 0.010, 0.028) + aura;
    col += (fill + edgeCol * (border * 1.05 + glow * (0.38 + 0.28 * uMid + 0.25 * cascade * uBeat))) * inDisk;

    // Luminous Poincaré disk boundary ring with rotating jewel nodes.
    float rim = exp(-abs(r - diskR) * 50.0) * (0.85 + 0.25 * uBeat + 0.18 * uHigh);
    float rimNodes = pow(0.5 + 0.5 * cos(bgAng * 6.0 - uTime * 0.6), 16.0) * exp(-abs(r - diskR) * 24.0);
    col += mix(edgeCol, vec3(0.96, 0.98, 1.0), 0.55) * (rim + rimNodes * (0.45 + 0.55 * uBeat));

    col = col / (1.0 + col * 0.38);
    FragColor = vec4(col, 1.0);
}
