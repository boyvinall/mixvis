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
uniform float uParam2; // Sunlight beam position offset
uniform float uParam3; // Glass palette shift

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// Vivid full-spectrum cathedral glass palette (ruby, sapphire, emerald, amber, violet).
vec3 glassPalette(float t, float shift) {
    vec3 a = vec3(0.45, 0.42, 0.50);
    vec3 b = vec3(0.52, 0.48, 0.48);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.02, 0.35, 0.68) + vec3(shift * 0.65);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = length(p);
    // Subtle breathing zoom tied to bass.
    float breath = 1.0 - 0.05 * sin(uTime * 0.7) - 0.04 * uBass;
    float rb = r * breath;

    // Gothic rose-window tracery: pane count grows with radius so panes keep a natural proportion.
    float spokes = floor(mix(8.0, 16.0, uParam1) + 0.5);
    float rings  = mix(3.0, 7.0, uParam1);
    float ringId = floor(rb * rings);
    float ringF  = fract(rb * rings);
    float nSeg   = spokes * (1.0 + floor(ringId * 0.5));

    // Each ring drifts slowly with its own direction and a gently rocking sway, like a hand-turned wheel.
    float ringDir = mod(ringId, 2.0) < 0.5 ? 1.0 : -1.0;
    float drift = ringDir * uTime * (0.035 + 0.012 * mod(ringId, 3.0));
    float sway  = 0.16 * sin(uTime * 0.13 + ringId * 1.9) + 0.07 * sin(uTime * 0.29 + ringId * 0.7);
    float baseAng = atan(p.y, p.x) + drift + sway;
    float angNorm = (baseAng + 3.14159265) / TAU * nSeg;
    float angId = floor(angNorm);
    float angF = fract(angNorm);

    // Lead width stays constant in screen space: angular edge distance is scaled by arc length per pane.
    float arcLen = TAU * max(rb, 0.05) / nSeg * rings;
    float edgeA = min(angF, 1.0 - angF) * arcLen;
    float edgeR = min(ringF, 1.0 - ringF);
    float edge = min(edgeA, edgeR);
    float leadLine = smoothstep(0.030, 0.075, edge);

    // Centre medallion: plain jewel inside, a single lead ring around it.
    float medallion = smoothstep(0.16, 0.185, rb);
    leadLine = mix(1.0, leadLine, medallion) * smoothstep(0.014, 0.032, abs(rb - 0.17));

    float rnd = hash21(vec2(mod(angId, nSeg), ringId));
    float rnd2 = hash21(vec2(mod(angId, nSeg) + 7.3, ringId + 13.1));

    // Rolling radial beat-lit wave activating concentric stained-glass panes.
    float wave = 0.5 + 0.5 * sin(ringId * 1.1 - uTime * 2.8 + rnd * 2.2);
    float panePulse = (0.55 + 0.65 * wave * (0.45 + 0.85 * uBeat));

    vec3 glassCol = glassPalette(rnd * 1.15 + rnd2 * 0.25 + uTime * 0.045, uParam3);

    // Two counter-sweeping volumetric sunlight beams backlighting the rose window.
    vec2 sun1 = vec2(sin(uTime * 0.58 + uParam2 * 3.14159), cos(uTime * 0.41 + uParam2 * 2.1)) * 0.85;
    vec2 sun2 = vec2(cos(uTime * 0.44 - uParam2 * 2.5), sin(uTime * 0.62 + uParam2 * 1.7)) * 0.78;
    float sunLight = 0.22
                   + 1.35 * exp(-length(p - sun1) * 1.85)
                   + 1.10 * exp(-length(p - sun2) * 2.10);

    // Faceted jewel bevel + internal diamond sparkle shimmer.
    float bevel = 0.68 + 0.36 * smoothstep(0.06, 0.36, edge);
    float facet = 0.84 + 0.18 * cos((angF - 0.5) * 6.283) * cos((ringF - 0.5) * 6.283);
    // Hand-made glass: each pane has an uneven tint gradient and faint streaking.
    float mottle = 0.90 + 0.18 * sin(angF * 2.6 + rnd * 6.28) * sin(ringF * 3.1 + rnd2 * 6.28)
                 + 0.05 * sin((angF + ringF) * 9.0 + rnd2 * 40.0);
    facet *= mottle;
    float sparkle = pow(0.5 + 0.5 * sin(rnd * 30.0 + uTime * 3.2), 10.0) * (0.35 + 0.85 * uHigh);
    vec3 col = glassCol * sunLight * bevel * facet * panePulse * (0.78 + 0.24 * uMid);
    col += mix(glassCol, vec3(1.0, 0.98, 0.90), 0.65) * sparkle * 0.55;

    // Bright center medallion jewel pulsing on the beat.
    float coreSpin = 0.5 + 0.5 * cos(atan(p.y, p.x) * 6.0 - uTime * 0.9);
    vec3 coreCol = glassPalette(0.75 + uTime * 0.06, uParam3)
                 * (0.75 + 0.65 * exp(-rb * 7.0) + 0.35 * coreSpin)
                 * (sunLight + 0.45 * uBeat);
    col = mix(coreCol, col, medallion);

    // Dark antique lead cames with warm golden/neon glint along edges on beat.
    vec3 leadCol = vec3(0.014, 0.012, 0.022) + glassCol * (0.14 * uBeat + 0.08 * wave);
    col = mix(leadCol, col, leadLine);

    // Subtle soft radiating light-rays behind the outer glass.
    float rayMask = pow(0.5 + 0.5 * cos((atan(p.y, p.x) + uTime * 0.08) * 12.0), 6.0) * smoothstep(0.75, 1.45, rb);
    col += glassPalette(uTime * 0.05 + 0.2, uParam3) * rayMask * (0.12 + 0.22 * uMid);

    // Stone archway vignette around the rose window.
    col *= clamp(1.18 - 0.26 * dot(p, p), 0.28, 1.0);
    col = col / (1.0 + col * 0.36);
    FragColor = vec4(col, 1.0);
}
