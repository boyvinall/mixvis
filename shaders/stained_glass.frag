#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Pane density scale
uniform float uParam2; // Sunlight drift speed
uniform float uParam3; // Glass palette shift

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

vec3 glassPalette(float t, float shift) {
    vec3 coolA = vec3(0.06, 0.36, 0.96);
    vec3 coolB = vec3(0.08, 0.88, 0.68);
    vec3 midA  = vec3(0.72, 0.16, 0.92);
    vec3 midB  = vec3(0.98, 0.24, 0.62);
    vec3 warmA = vec3(0.96, 0.16, 0.18);
    vec3 warmB = vec3(1.00, 0.72, 0.12);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, t);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = length(p);
    float a = atan(p.y, p.x) + uTime * 0.04;

    // Gothic radial rose-window tracery (distinct from organic Voronoi cells).
    float spokes = floor(mix(6.0, 18.0, uParam1) + 0.5);
    float rings  = mix(2.0, 7.0, uParam1);

    float angNorm = (a + 3.14159265) / TAU * spokes;
    float angId = floor(angNorm);
    float angF = fract(angNorm);

    // Slight arch curve per ring gives classic leaded cathedral petal panes.
    float ringPos = r * rings + 0.18 * sin(angF * 3.14159265);
    float ringId = floor(ringPos);
    float ringF = fract(ringPos);

    float edgeA = min(angF, 1.0 - angF) * max(r * 2.2, 0.35);
    float edgeR = min(ringF, 1.0 - ringF);
    float edge = min(edgeA, edgeR);
    float leadLine = smoothstep(0.045, 0.095, edge);

    // Center medallion ring.
    float medallion = smoothstep(0.16, 0.18, r);
    leadLine *= smoothstep(0.015, 0.032, abs(r - 0.17));

    float rnd = hash21(vec2(mod(angId, spokes), ringId));
    vec3 glassCol = glassPalette(clamp(rnd * 0.85 + 0.15 * sin(uTime * 0.35 + rnd * TAU), 0.0, 1.0), uParam3);

    // Focused sunlit beam sweeping brightly across the stained glass window.
    float drift = mix(0.15, 2.2, uParam2);
    vec2 sunPos = vec2(sin(uTime * drift), cos(uTime * drift * 0.68)) * 0.85;
    float sunDist = length(p - sunPos);
    float sunLight = 0.24 + 1.45 * exp(-sunDist * 1.85);

    // Subtle frosted bevel & diamond-cut sparkle inside each pane.
    float bevel = 0.72 + 0.28 * smoothstep(0.08, 0.35, edge);
    float facet = 0.88 + 0.12 * cos((angF - 0.5) * 6.0) * cos((ringF - 0.5) * 6.0);
    vec3 col = glassCol * sunLight * bevel * facet * (0.78 + 0.18 * uMid + 0.16 * uHigh);

    // Bright center medallion glow.
    vec3 coreCol = glassPalette(0.85, uParam3) * (0.65 + 0.45 * exp(-r * 8.0)) * sunLight;
    col = mix(coreCol, col, medallion);

    // Antique dark lead cames with subtle glint on beat.
    vec3 leadCol = vec3(0.015, 0.014, 0.020) + glassCol * (0.06 * uBeat);
    col = mix(leadCol, col, leadLine);

    // Stone archway vignette around the rose window.
    col *= clamp(1.18 - 0.26 * dot(p, p), 0.28, 1.0);
    col = col / (1.0 + col * 0.34);
    FragColor = vec4(col, 1.0);
}
