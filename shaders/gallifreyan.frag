#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Ring zoom / breathing scale
uniform float uParam2; // Glow & brass sheen intensity
uniform float uParam3; // Palette (Gallifreyan gold/amber <-> temporal cyan/gold)

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

// Anti-aliased ring stroke centered at origin.
float ring(float r, float radius, float width) {
    return smoothstep(width, width * 0.25, abs(r - radius));
}

// Anti-aliased angular arc segment around a circle.
float arc(vec2 p, float radius, float width, float startAng, float span) {
    float r = length(p);
    float a = atan(p.y, p.x);
    float d = mod(a - startAng + TAU, TAU);
    float inAng = smoothstep(0.0, 0.04, d) * smoothstep(span, span - 0.04, d);
    return ring(r, radius, width) * inAng;
}

// Circular Gallifreyan glyph cluster (nested word-circle with internal dots & arcs).
float wordCluster(vec2 p, float radius, float seed) {
    float r = length(p);
    float g = 0.0;
    // Outer word circle.
    g += ring(r, radius, 0.009) * 0.95;
    // Slightly offset inner concentric ring.
    vec2 innerOff = vec2(cos(seed * 5.0), sin(seed * 5.0)) * radius * 0.18;
    float ri = length(p - innerOff);
    g += ring(ri, radius * 0.68, 0.006) * 0.72;
    // Small orbital dot nodes sitting on or near the rim.
    int dots = 2 + int(floor(hash11(seed * 7.3) * 3.0));
    for (int i = 0; i < 4; i++) {
        if (i >= dots) break;
        float fi = float(i);
        float a = hash11(seed * 13.7 + fi * 4.1) * TAU;
        vec2 dp = vec2(cos(a), sin(a)) * radius * mix(0.45, 0.92, hash11(seed * 19.1 + fi));
        float dr = 0.016 + 0.012 * hash11(seed * 23.3 + fi);
        float d = length(p - dp);
        g += smoothstep(dr, dr * 0.35, d) * 0.85;
    }
    // Interior arc flourish.
    g += arc(p, radius * 0.42, 0.005, seed * 3.1, 2.4 + 1.5 * hash11(seed * 29.0)) * 0.8;
    return g;
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    float zoom = mix(1.08, 0.82, uParam1) - 0.03 * uBass;
    vec2 p = uv * zoom;
    float r = length(p);
    float ang = atan(p.y, p.x);

    vec3 goldCol  = vec3(1.00, 0.72, 0.24);
    vec3 bronzeCol = vec3(0.78, 0.42, 0.14);
    vec3 creamCol = vec3(1.00, 0.93, 0.74);
    vec3 cyanCol  = vec3(0.28, 0.88, 1.00);
    vec3 mainCol  = mix(goldCol, mix(goldCol, cyanCol, 0.45), uParam3);
    vec3 accCol   = mix(bronzeCol, cyanCol, uParam3 * 0.75);

    // Warm obsidian background with subtle radial celestial glow.
    vec3 bg = mix(vec3(0.035, 0.018, 0.008), vec3(0.012, 0.022, 0.042), uParam3);
    vec3 col = bg + mainCol * exp(-r * 2.1) * (0.14 + 0.10 * uMid + 0.10 * uBeat);

    float glowBoost = mix(0.65, 1.35, uParam2);
    float ink = 0.0;
    float fineInk = 0.0;

    // Outer double framing rings (slow clockwise rotation).
    vec2 pOuter = p * rot(uTime * 0.10);
    ink += ring(r, 0.88, 0.012);
    ink += ring(r, 0.84, 0.005) * 0.7;
    // Precision clockwork tick marks around the outer bezel.
    float outerAng = atan(pOuter.y, pOuter.x);
    float ticks = pow(0.5 + 0.5 * cos(outerAng * 72.0), 14.0);
    fineInk += ticks * smoothstep(0.84, 0.845, r) * smoothstep(0.88, 0.875, r) * 0.85;

    // Counter-rotating broken Gallifreyan arcs.
    vec2 pMid1 = p * rot(-uTime * 0.18);
    ink += arc(pMid1, 0.76, 0.009, 0.2, 2.2) * 0.95;
    ink += arc(pMid1, 0.76, 0.009, 2.8, 1.9) * 0.95;
    ink += arc(pMid1, 0.76, 0.009, 5.1, 0.9) * 0.95;

    vec2 pMid2 = p * rot(uTime * 0.24);
    ink += arc(pMid2, 0.64, 0.007, 0.8, 3.1) * 0.85;
    ink += arc(pMid2, 0.64, 0.007, 4.3, 1.4) * 0.85;

    // Orbiting word-circle clusters between the main rings.
    vec2 pWords = p * rot(-uTime * 0.14);
    const int CLUSTERS = 6;
    for (int i = 0; i < CLUSTERS; i++) {
        float fi = float(i);
        float a = fi * (TAU / float(CLUSTERS)) + 0.22;
        float dist = 0.50 + 0.08 * sin(fi * 2.3);
        vec2 cPos = vec2(cos(a), sin(a)) * dist;
        vec2 lp = (pWords - cPos) * rot(uTime * (0.28 + 0.07 * fi) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0));
        float cRad = 0.13 + 0.03 * hash11(fi * 5.7 + 1.0);
        ink += wordCluster(lp, cRad, fi + 1.3) * 0.85;
    }

    // Inner counter-rotating filigree ring with 12 notches.
    vec2 pInner = p * rot(uTime * 0.30);
    float innerAng = atan(pInner.y, pInner.x);
    ink += ring(r, 0.31, 0.009) * 0.92;
    ink += ring(r, 0.26, 0.005) * 0.70;
    float innerTicks = pow(0.5 + 0.5 * cos(innerAng * 12.0), 18.0);
    fineInk += innerTicks * smoothstep(0.26, 0.265, r) * smoothstep(0.31, 0.305, r);

    // Central compass / Seal-inspired emblem pulsing softly with the beat.
    vec2 pCore = p * rot(-uTime * 0.22);
    ink += ring(r, 0.14 + 0.012 * uBeat, 0.008) * 1.1;
    ink += ring(r, 0.055, 0.007) * 1.15;
    float coreAng = atan(pCore.y, pCore.x);
    float spokes = pow(0.5 + 0.5 * cos(coreAng * 3.0), 22.0) * smoothstep(0.055, 0.06, r) * smoothstep(0.26, 0.25, r);
    fineInk += spokes * 0.85;

    // Glowing inscribed brass lines & soft bloom.
    float softHalo = exp(-abs(r - 0.86) * 14.0) * 0.22
                   + exp(-abs(r - 0.31) * 16.0) * 0.18
                   + exp(-r * 6.5) * (0.28 + 0.45 * uBeat);

    col += accCol * softHalo * glowBoost * (0.75 + 0.35 * uMid);
    col += mainCol * (ink * 0.95 + fineInk * 0.75) * glowBoost * (0.85 + 0.38 * uBeat);
    col += creamCol * clamp(ink - 0.65, 0.0, 1.0) * (0.65 + 0.50 * uHigh);

    // Faint diagonal sheen sweeping across the etched brass geometry.
    float sheen = exp(-abs(dot(uv, normalize(vec2(0.8, 0.6))) - sin(uTime * 0.35) * 1.1) * 5.0);
    col += creamCol * sheen * (ink + fineInk) * 0.35;

    col = col / (1.0 + col * 0.40);
    col *= clamp(1.16 - 0.25 * dot(uv, uv), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
