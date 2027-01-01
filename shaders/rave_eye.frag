#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Blink rate / speed
uniform float uParam2; // Iris spiral twist & detail intensity
uniform float uParam3; // Rave palette shift (acid cyan/magenta/lime <-> hot pink/gold/UV violet)

const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// Early-90s UV/blacklight fluorescent cosine palette.
vec3 ravePalette(float t, float shift) {
    vec3 a = vec3(0.55, 0.50, 0.60);
    vec3 b = vec3(0.45, 0.48, 0.40);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = mix(vec3(0.00, 0.35, 0.68), vec3(0.82, 0.16, 0.48), shift);
    return clamp(a + b * cos(TAU * (c * t + d)), 0.0, 1.0);
}

// Periodic asymmetric blink factor: 1.0 = wide open, 0.0 = closed.
// Includes an occasional double-blink for personality.
float computeBlink(float t, float rate) {
    float period = mix(6.0, 2.8, rate);
    float cycle = floor(t / period);
    float phase = fract(t / period);

    // Primary blink near the end of each cycle.
    float closeStart = 0.74;
    float closeLen   = 0.085;
    float holdLen    = 0.04;
    float openLen    = 0.115;

    float down = smoothstep(closeStart, closeStart + closeLen, phase);
    float up   = smoothstep(closeStart + closeLen + holdLen, closeStart + closeLen + holdLen + openLen, phase);
    float b1   = down * (1.0 - up);

    // Occasional double-blink earlier in the cycle.
    float doDouble = step(0.68, hash21(vec2(cycle, 7.13)));
    float dStart = 0.48;
    float dDown  = smoothstep(dStart, dStart + 0.075, phase);
    float dUp    = smoothstep(dStart + 0.105, dStart + 0.21, phase);
    float b2     = doDouble * dDown * (1.0 - dUp);

    float closed = clamp(max(b1, b2), 0.0, 1.0);
    // Subtle beat-reactive lid pulse when open.
    float lidPulse = 0.05 * uBeat * (1.0 - closed);
    return clamp(1.0 - closed - lidPulse, 0.0, 1.0);
}

// Returns the signed distance to an almond eye opening and its top/bottom lid y values.
float eyeAperture(vec2 p, float halfW, float maxOpen, float openAmt, out float upperLid, out float lowerLid) {
    float nx = p.x / halfW;
    float xClamped = clamp(nx, -1.0, 1.0);
    // Classic smooth almond curve: tapers crisply to outer/inner corners.
    float arch = pow(max(1.0 - xClamped * xClamped, 0.0), 1.35);
    float openH = maxOpen * (0.04 + 0.96 * openAmt);

    // Upper lid arches slightly higher than lower lid for a stylised graphic silhouette.
    upperLid =  openH * arch * 1.06;
    lowerLid = -openH * arch * 0.90;

    float inX = abs(nx) - 1.0;
    float dTop = p.y - upperLid;
    float dBot = lowerLid - p.y;
    float dY = max(dTop, dBot);

    if (abs(nx) <= 1.0) {
        return dY;
    }
    return length(vec2(inX * halfW, max(dY, 0.0)));
}

vec3 renderBackground(vec2 p, float r, float a) {
    float shift = uParam3;
    float beatBoost = 0.15 + 0.85 * uBeat;

    // Deep UV blacklight void.
    vec3 col = mix(vec3(0.03, 0.01, 0.09), vec3(0.06, 0.01, 0.07), shift);

    // 1) Rotating acid sunburst rays radiating from behind the eye.
    float rayAngle = a + uTime * 0.22 + sin(uTime * 0.45) * 0.18;
    float rays = smoothstep(0.0, 0.45, sin(rayAngle * 14.0 + r * 1.8));
    float rayMask = smoothstep(0.18, 0.95, r) * (0.35 + 0.40 * uMid + 0.25 * uBass);
    vec3 rayCol = mix(
        ravePalette(0.12 + shift * 0.15, shift),
        ravePalette(0.62 + uTime * 0.06, shift),
        0.5 + 0.5 * sin(rayAngle * 3.0 - uTime * 0.5)
    );
    col += rayCol * rays * rayMask * 0.28;

    // 2) Warped polar acid-checkerboard tunnel drifting toward the viewer.
    float tunnelR = 1.0 / (r + 0.16);
    vec2 tp = vec2(
        a / TAU * 12.0 + sin(uTime * 0.35 + r * 2.5) * 0.35,
        tunnelR * 1.25 - uTime * (1.1 + 0.35 * uBass)
    );
    vec2 tid = floor(tp);
    vec2 tf  = fract(tp);
    float checker = mod(tid.x + tid.y, 2.0);
    float edge = min(min(tf.x, 1.0 - tf.x), min(tf.y, 1.0 - tf.y));
    float gridLine = smoothstep(0.09, 0.01, edge);
    float tunnelFade = smoothstep(0.12, 0.55, r) * exp(-0.32 * r);

    vec3 neonCyan    = mix(vec3(0.00, 0.96, 0.88), vec3(1.00, 0.84, 0.08), shift);
    vec3 neonMagenta = mix(vec3(1.00, 0.12, 0.72), vec3(0.58, 0.10, 1.00), shift);
    vec3 neonLime    = mix(vec3(0.72, 1.00, 0.10), vec3(1.00, 0.28, 0.45), shift);

    vec3 tileCol = mix(neonMagenta, neonCyan, checker) * 0.22 * (0.45 + 0.55 * sin(tid.y * 0.5 - uTime * 2.0));
    col += tileCol * tunnelFade;
    col += mix(neonCyan, neonMagenta, 0.5 + 0.5 * sin(uTime * 0.7 + tunnelR)) * gridLine * tunnelFade * (0.34 + 0.44 * uBass);

    // 3) Expanding concentric beat shockwave rings.
    float ringCoord = fract(r * 2.2 - uTime * 0.65);
    float ring = exp(-abs(ringCoord - 0.5) * 28.0) * smoothstep(0.25, 0.9, r);
    col += neonLime * ring * (0.28 + 0.65 * beatBoost) * 0.48;

    // 4) Outward-drifting retro 90s flyer 4-point starbursts.
    for (int i = 0; i < 8; i++) {
        float fi = float(i);
        float cellPhase = fract(uTime * 0.16 + fi * 0.125);
        float ang = fi * 0.7854 + sin(uTime * 0.25 + fi * 2.1) * 0.28 + uTime * 0.12;
        float dist = mix(0.28, 1.65, cellPhase);
        vec2 spos = vec2(cos(ang), sin(ang)) * dist;
        vec2 lp = rot(uTime * (0.9 + fi * 0.15) + fi) * (p - spos);
        float sz = (0.048 + 0.022 * uHigh) * sin(cellPhase * PI);
        // Concave 4-point star (astroid-like flyer sparkle).
        vec2 q = abs(lp) / max(sz, 0.0001);
        float dStar = (pow(q.x, 0.55) + pow(q.y, 0.55) - 1.0) * sz;
        float starGlow = exp(-max(dStar, 0.0) * 42.0);
        float starFill = smoothstep(0.004, -0.002, dStar);
        vec3 sc = ravePalette(fi * 0.14 + uTime * 0.08, shift);
        col += sc * (starFill * 0.95 + starGlow * 0.42) * (0.55 + 0.45 * uBeat);
    }

    // Center UV aura glow behind the eye.
    float centerGlow = exp(-dot(p * vec2(0.75, 1.25), p * vec2(0.75, 1.25)) * 2.4);
    col += mix(neonMagenta, neonCyan, 0.5 + 0.5 * sin(uTime * 0.8)) * centerGlow * (0.30 + 0.25 * uBass);

    return col;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    p.x *= aspect;

    // Slight bass punch zoom.
    p *= 1.0 - 0.03 * uBass - 0.025 * uBeat;

    float r = length(p);
    float a = atan(p.y, p.x);

    vec3 col = renderBackground(p, r, a);

    // Core early-90s neon accents synced to uParam3.
    float shift = uParam3;
    vec3 primaryNeon   = mix(vec3(0.05, 1.00, 0.86), vec3(1.00, 0.88, 0.12), shift);
    vec3 secondaryNeon = mix(vec3(1.00, 0.10, 0.74), vec3(1.00, 0.18, 0.52), shift);
    vec3 acidAccent    = mix(vec3(0.80, 1.00, 0.08), vec3(0.18, 0.96, 1.00), shift);

    // Eye geometry & blink envelope.
    float openAmt = computeBlink(uTime, uParam1);
    float halfW = 0.76;
    float maxOpen = 0.34;
    float upperLid = 0.0;
    float lowerLid = 0.0;
    float dEye = eyeAperture(p, halfW, maxOpen, openAmt, upperLid, lowerLid);

    // Subtle organic gaze drift.
    vec2 gaze = vec2(
        sin(uTime * 0.55) * 0.11 + sin(uTime * 1.9) * 0.015 * uHigh,
        cos(uTime * 0.41) * 0.035 + (openAmt - 1.0) * 0.02
    );
    vec2 ep = p - gaze;
    float er = length(ep);
    float ea = atan(ep.y, ep.x);

    // Eyelashes / rave starburst spikes fanning from the upper and lower lids.
    // These flex downward cleanly as the eye blinks shut.
    float lashGlow = 0.0;
    const int NUM_UPPER = 9;
    for (int i = 0; i < NUM_UPPER; i++) {
        float fi = (float(i) / float(NUM_UPPER - 1)) * 2.0 - 1.0; // -1..1
        float lx = fi * halfW * 0.82;
        float arch = pow(max(1.0 - fi * fi, 0.0), 1.35);
        float baseY = maxOpen * (0.04 + 0.96 * openAmt) * arch * 1.06;
        vec2 base = vec2(lx, baseY);

        // Fan outward when open; flip smoothly downward past horizontal as the eye shuts.
        float openAng = PI * 0.5 - fi * 0.78;
        float shutAng = -PI * 0.5 + fi * 0.52;
        float fanAng = mix(shutAng, openAng, smoothstep(0.05, 0.75, openAmt));
        float lashLen = mix(0.11, 0.22, 1.0 - abs(fi) * 0.42) * (0.68 + 0.32 * openAmt) + 0.035 * uBeat;
        vec2 dir = vec2(cos(fanAng), sin(fanAng));
        vec2 rel = p - base;
        float proj = clamp(dot(rel, dir), 0.0, lashLen);
        float dLash = length(rel - dir * proj);
        float taper = mix(0.017, 0.003, proj / max(lashLen, 0.001));
        float lashBody = smoothstep(taper + 0.006, taper, dLash);
        float lashHalo = exp(-dLash * 38.0) * 0.38 * step(proj, lashLen + 0.02);
        lashGlow = max(lashGlow, lashBody + lashHalo);
    }

    const int NUM_LOWER = 5;
    for (int i = 0; i < NUM_LOWER; i++) {
        float fi = (float(i) / float(NUM_LOWER - 1)) * 2.0 - 1.0;
        float lx = fi * halfW * 0.58;
        float arch = pow(max(1.0 - fi * fi, 0.0), 1.35);
        float baseY = -maxOpen * (0.04 + 0.96 * openAmt) * arch * 0.90;
        vec2 base = vec2(lx, baseY);

        float fanAng = -PI * 0.5 + fi * 0.48;
        float lashLen = 0.075 * (0.55 + 0.45 * openAmt) + 0.025 * uHigh;
        vec2 dir = vec2(cos(fanAng), sin(fanAng));
        vec2 rel = p - base;
        float proj = clamp(dot(rel, dir), 0.0, lashLen);
        float dLash = length(rel - dir * proj);
        float taper = mix(0.009, 0.002, proj / max(lashLen, 0.001));
        float lashBody = smoothstep(taper + 0.005, taper, dLash);
        float lashHalo = exp(-dLash * 50.0) * 0.28;
        lashGlow = max(lashGlow, (lashBody + lashHalo) * 0.78);
    }

    col += mix(secondaryNeon, acidAccent, 0.35 + 0.35 * sin(uTime * 1.1 + p.x * 2.0)) * lashGlow;

    // Outer double-ring rave flyer halo around the eye silhouette.
    float outerHalo = exp(-max(dEye, 0.0) * 10.0) * 0.48;
    float outerLine = exp(-abs(dEye - 0.055) * 95.0) * (0.55 + 0.45 * uMid);
    col += secondaryNeon * outerHalo;
    col += primaryNeon * outerLine;

    // Inside the eye opening (sclera, iris, pupil, specular highlights).
    float eyeMask = smoothstep(0.008, -0.008, dEye);
    if (eyeMask > 0.001) {
        // Sclera with subtle UV tint and crisp top-eyelid shadow.
        vec3 sclera = mix(vec3(0.90, 0.94, 1.00), vec3(0.98, 0.92, 0.98), shift);
        float cornerShade = smoothstep(0.55, 0.85, abs(p.x / halfW));
        float lidShadow = smoothstep(0.0, 0.11, upperLid - p.y);
        sclera *= mix(0.55, 1.0, lidShadow);
        sclera = mix(sclera, mix(vec3(0.55, 0.22, 0.85), vec3(0.85, 0.20, 0.55), shift), cornerShade * 0.55);

        // Subtle graphic radial veins near the edges of the sclera.
        float veinWave = smoothstep(0.88, 0.99, sin(a * 16.0 + sin(r * 18.0 - uTime * 0.6)));
        sclera = mix(sclera, secondaryNeon * 0.85, veinWave * cornerShade * 0.28);

        vec3 eyeCol = sclera;

        // Iris: hypnotic rotating acid spiral + radial striations.
        float irisR = 0.255 + 0.015 * uBass;
        float irisMask = smoothstep(irisR + 0.008, irisR - 0.006, er);
        if (irisMask > 0.001) {
            float twist = mix(2.0, 10.0, uParam2);
            float nr = er / max(irisR, 0.001);
            float spiralPhase = ea * 4.0 + nr * twist - uTime * (1.8 + 0.5 * uBass);
            float spiral = 0.5 + 0.5 * sin(spiralPhase);
            float spokes = 0.5 + 0.5 * sin(ea * 18.0 - uTime * 0.9 + sin(nr * 8.0) * 0.5);

            vec3 irisCol = ravePalette(nr * 0.85 - uTime * 0.22 + spiral * 0.35 + uParam2 * 0.2, shift);
            irisCol = mix(irisCol, acidAccent, pow(spokes, 3.0) * 0.45 * (0.5 + 0.5 * uMid));
            irisCol *= 0.65 + 0.55 * spiral;

            // Inner starburst ring around the pupil.
            float burstR = 0.48 + 0.08 * sin(ea * 10.0 + uTime * 2.5);
            float burst = exp(-abs(nr - burstR) * 14.0);
            irisCol += acidAccent * burst * (0.4 + 0.6 * uHigh);

            // Crisp dark-violet + neon limbal ring.
            float limbalDark = smoothstep(0.84, 0.98, nr);
            irisCol = mix(irisCol, vec3(0.05, 0.01, 0.12), limbalDark * 0.82);
            float limbalGlow = exp(-abs(nr - 0.95) * 28.0);
            irisCol += primaryNeon * limbalGlow * (0.7 + 0.5 * uBass);

            eyeCol = mix(eyeCol, irisCol, irisMask);
        }

        // Pupil: deep void black that dilates with bass/beat.
        float pupilR = mix(0.095, 0.145, clamp(0.45 * uBass + 0.55 * uBeat, 0.0, 1.0));
        float pupilMask = smoothstep(pupilR + 0.006, pupilR - 0.005, er);
        float pupilRing = exp(-abs(er - pupilR) * 110.0);
        eyeCol = mix(eyeCol, vec3(0.015, 0.005, 0.04), pupilMask);
        eyeCol += mix(primaryNeon, secondaryNeon, 0.5) * pupilRing * (0.55 + 0.65 * uBeat);

        // Crisp stylised dual specular highlights (independent of eyelid blink).
        vec2 h1 = (ep - vec2(-0.085, 0.095));
        float dH1 = length(h1 * vec2(0.85, 1.25)) - 0.042;
        vec2 h2 = (ep - vec2(0.075, -0.065));
        float dH2 = length(h2) - 0.018;
        float spec = smoothstep(0.008, -0.004, min(dH1, dH2));
        eyeCol = mix(eyeCol, vec3(1.0, 0.98, 1.0), spec * 0.95);

        col = mix(col, eyeCol, eyeMask);
    }

    // Thick neon vector outline around the almond eye opening.
    float outline = smoothstep(0.022, 0.004, abs(dEye));
    float outlineCore = smoothstep(0.008, 0.0, abs(dEye));
    vec3 rimCol = mix(secondaryNeon, primaryNeon, smoothstep(-0.5, 0.5, p.y / maxOpen));
    col = mix(col, vec3(0.03, 0.01, 0.08), smoothstep(0.032, 0.014, abs(dEye)) * 0.65);
    col += rimCol * outline * (0.85 + 0.35 * uBeat);
    col += vec3(1.0) * outlineCore * 0.55;

    // Bright laser seam flash when the eye is fully blinked shut.
    float closedAmt = 1.0 - openAmt;
    if (closedAmt > 0.75) {
        float flash = smoothstep(0.75, 0.98, closedAmt);
        float seam = exp(-abs(p.y) * 55.0) * smoothstep(halfW * 1.15, halfW * 0.3, abs(p.x));
        col += mix(primaryNeon, vec3(1.0), 0.5) * seam * flash * 0.85;
    }

    // Subtle early-90s CRT scanlines and gentle edge falloff.
    float scan = 0.975 + 0.025 * sin(vUV.y * uResolution.y * 1.15);
    col *= scan;
    col *= clamp(1.12 - 0.18 * dot(p / vec2(aspect, 1.0), p / vec2(aspect, 1.0)), 0.35, 1.0);

    // Gentle highlight compression to keep neons punchy without clipping flat.
    col = col / (1.0 + col * 0.28);

    FragColor = vec4(col, 1.0);
}
