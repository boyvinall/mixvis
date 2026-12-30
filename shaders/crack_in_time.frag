#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Rift opening width
uniform float uParam2; // Energy flare & shaft intensity
uniform float uParam3; // Rift palette (golden regeneration <-> cyan/white temporal tear)

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
        mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = m * p * 2.03;
        a *= 0.5;
    }
    return v;
}

// Iconic jagged zig-zag "Crack in Time" profile running across the frame.
float crackCenterY(float x) {
    float base = 0.08 * sin(x * 1.45 + 0.4) - 0.06 * x;
    // Sharp piecewise angular kinks reminiscent of the classic bedroom-wall crack.
    float kink1 = 0.14 * abs(fract(x * 0.65 + 0.18) - 0.5) - 0.035;
    float kink2 = 0.075 * abs(fract(x * 1.9 + 0.35) - 0.5) - 0.018;
    float micro = 0.025 * (fbm(vec2(x * 5.2, 1.7)) - 0.5);
    return base + kink1 + kink2 + micro;
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    // Subtle breathing camera sway.
    vec2 p = uv + vec2(sin(uTime * 0.18) * 0.03, cos(uTime * 0.23) * 0.02);

    // Dark textured plaster/stone wall illuminated near the rift.
    float wallTex = fbm(p * 3.8) * 0.65 + fbm(p * 11.5) * 0.35;
    vec3 col = mix(vec3(0.014, 0.012, 0.024), vec3(0.048, 0.040, 0.065), wallTex);

    // Rift geometry: tapers to sharp hairline points toward the edges.
    float cy = crackCenterY(p.x);
    float dy = p.y - cy;
    float distY = abs(dy);

    float taper = smoothstep(1.55, 0.15, abs(p.x));
    float openWidth = mix(0.018, 0.072, uParam1) * (0.85 + 0.35 * sin(uTime * 0.65) + 0.42 * uBass);
    float halfGap = openWidth * taper * (0.72 + 0.55 * fbm(vec2(p.x * 3.2, uTime * 0.25)));

    // Two secondary hairline fracture branches splitting off the main crack.
    float b1Mask = smoothstep(0.0, 0.25, p.x - 0.15) * smoothstep(1.15, 0.45, p.x);
    float b1Dist = abs(dy - (p.x - 0.15) * 0.38 - 0.02 * sin(p.x * 16.0));
    float b2Mask = smoothstep(0.0, -0.25, p.x + 0.22) * smoothstep(-1.2, -0.45, p.x);
    float b2Dist = abs(dy + (p.x + 0.22) * 0.42 + 0.018 * sin(p.x * 19.0));

    float branchGlow = (exp(-b1Dist * 95.0) * b1Mask + exp(-b2Dist * 95.0) * b2Mask) * (0.45 + 0.55 * uBeat);

    // Rift palette: classic white-gold regeneration energy <-> cool cyan/white temporal tear.
    vec3 coreGold  = vec3(1.00, 0.96, 0.82);
    vec3 outerGold = vec3(1.00, 0.62, 0.16);
    vec3 deepGold  = vec3(0.55, 0.18, 0.06);

    vec3 coreCyan  = vec3(0.92, 0.98, 1.00);
    vec3 outerCyan = vec3(0.24, 0.82, 1.00);
    vec3 deepCyan  = vec3(0.08, 0.22, 0.58);

    vec3 coreCol  = mix(coreGold,  coreCyan,  uParam3);
    vec3 outerCol = mix(outerGold, outerCyan, uParam3);
    vec3 deepCol  = mix(deepGold,  deepCyan,  uParam3);

    float flare = mix(0.75, 1.45, uParam2) * (0.85 + 0.45 * uBeat);

    // Volumetric light rays spilling upward and downward out of the open rift.
    float shaftNoise = fbm(vec2(p.x * 4.5 + sign(dy) * 0.4, distY * 1.4 - uTime * 0.45));
    float shafts = exp(-distY * mix(3.4, 1.9, uParam2)) * taper * (0.42 + 0.95 * shaftNoise);

    // Blinding interior tear and glowing rim on the wall.
    float inside = smoothstep(halfGap + 0.008, halfGap - 0.004, distY) * taper;
    float edgeGlow = exp(-max(distY - halfGap, 0.0) * 32.0) * taper;
    float wideBloom = exp(-distY * 5.2) * taper;

    // Illuminate the cracked wall texture with warm leaking light.
    col += outerCol * shafts * (0.48 + 0.65 * wallTex) * flare;
    col += deepCol * wideBloom * (0.55 + 0.35 * uMid) * flare;
    col += outerCol * (edgeGlow * 1.15 + branchGlow * 0.85) * flare;
    col = mix(col, coreCol * (1.45 + 0.55 * uBeat), inside);

    // Floating glowing temporal dust/ember motes drifting out of the crack.
    vec2 mp = p * vec2(7.0, 4.5) - vec2(0.0, uTime * 0.35);
    vec2 mid = floor(mp);
    vec2 mf = fract(mp) - 0.5;
    float mh = hash21(mid);
    if (mh > 0.72) {
        vec2 mOff = vec2(hash21(mid + 9.1), hash21(mid + 17.7)) - 0.5;
        float md = length(mf - mOff * 0.6);
        float nearCrack = smoothstep(0.65, 0.05, abs(cy - p.y));
        float mote = exp(-md * 22.0) * nearCrack * (0.55 + 0.55 * uHigh);
        col += coreCol * mote * flare;
    }

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.16 - 0.28 * dot(uv, uv), 0.16, 1.0);
    FragColor = vec4(col, 1.0);
}
