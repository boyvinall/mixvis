#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Blob radius scale
uniform float uParam2; // Orbit spread
uniform float uParam3; // Palette phase offset

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.38, 0.58);
    vec3 b = vec3(0.50, 0.42, 0.40);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.82, 0.18, 0.52);
    return a + b * cos(6.28318 * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float t = uTime * 0.65;
    float field = 0.0;
    vec2 grad = vec2(0.0);
    vec3 colorSum = vec3(0.0);
    float colorWeight = 0.0;
    float top1 = 0.0;
    float top2 = 0.0;

    for (float i = 0.0; i < 6.0; i++) {
        float phase = i * 1.0471975;
        float escape = 1.0 + 0.3 * smoothstep(0.35, 1.0, sin(t * 0.23 + i * 2.1));
        vec2 center = vec2(
            sin(t * (0.62 + 0.08 * i) + phase) * (0.54 + 0.42 * uParam2 + 0.04 * uMid),
            cos(t * (0.48 + 0.11 * i) - phase * 1.3) * (0.42 + 0.32 * uParam2 + 0.03 * uMid)
        ) * escape;
        float radius = (0.13 + 0.14 * uParam1) + 0.05 * sin(t * 1.1 + i * 2.3) + 0.02 * uBass;
        vec2 d = p - center;
        float dist2 = dot(d, d) + 0.0004;
        float contrib = (radius * radius) / dist2;

        field += contrib;
        grad += -2.0 * contrib * d / dist2;

        // Track top two ball influences to reveal soft seams where blobs press together.
        if (contrib > top1) {
            top2 = top1;
            top1 = contrib;
        } else if (contrib > top2) {
            top2 = contrib;
        }

        // Sharper color weighting keeps each ball's hue distinct right up to the seam.
        float w = contrib * contrib;
        colorSum += palette(i * 0.17 + uTime * 0.08 + uParam3 * 0.5 + 0.2 * uHigh) * w;
        colorWeight += w;
    }

    vec3 avgCol = colorSum / max(colorWeight, 0.0001);
    vec3 col = vec3(0.015, 0.012, 0.035) + avgCol * smoothstep(0.55, 1.0, field) * 0.16;

    // Crisp, derivative-anti-aliased liquid membrane edge.
    float aa = max(fwidth(field) * 1.25, 0.004);
    float surface = smoothstep(1.0 - aa, 1.0 + aa, field);
    float rim = exp(-pow((field - 1.0) / (0.045 + aa), 2.0));

    // Per-ball contact seam where the two strongest balls are nearly equal.
    float balance = (top1 - top2) / max(top1 + top2, 0.0001);
    float seamAA = max(fwidth(balance) * 1.2, 0.015);
    float seam = 1.0 - smoothstep(0.0, 0.18 + seamAA, balance);
    float seamEdge = exp(-pow((balance - 0.10) / (0.045 + seamAA * 0.5), 2.0));

    // Exact 3D dome normal for height z = sqrt(1 - 1/field).
    // Dividing grad by field^2 cancels the 1/d^2 pole so every blob shades as a smooth sphere.
    float invF = 1.0 / max(field, 0.0001);
    float nz = sqrt(max(1.0 - invF, 0.0001));
    float avgR = 0.13 + 0.14 * uParam1;
    vec2 nxy = -grad * (0.5 * invF * invF) * avgR;
    vec3 n = normalize(vec3(nxy, nz));
    vec3 l1 = normalize(vec3(0.55, 0.68, 0.85));
    vec3 l2 = normalize(vec3(-0.7, -0.45, 0.7));
    float diff = max(dot(n, l1), 0.0);
    float spec1 = pow(max(dot(n, normalize(l1 + vec3(0.0, 0.0, 1.0))), 0.0), 64.0);
    float spec2 = pow(max(dot(n, normalize(l2 + vec3(0.0, 0.0, 1.0))), 0.0), 28.0);
    float fresnel = pow(1.0 - max(n.z, 0.0), 3.2);

    vec3 bodyCol = avgCol * (0.28 + 0.72 * diff);
    bodyCol += vec3(1.0, 0.96, 1.0) * spec1 * (0.85 + 0.55 * uHigh);
    bodyCol += palette(uTime * 0.15 + 0.5) * (spec2 * 0.55 + fresnel * 0.75);
    // Subtle dark crease and rim catch along each ball's contact boundary.
    bodyCol *= 1.0 - 0.20 * seam;
    bodyCol += mix(avgCol, vec3(1.0), 0.35) * seamEdge * (0.10 + 0.08 * uBeat);

    col = mix(col, bodyCol, surface);
    col += mix(avgCol, vec3(1.0), 0.25) * rim * (0.55 + 0.35 * uBeat);

    col = col / (1.0 + col * 0.32);
    col *= clamp(1.16 - 0.30 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
