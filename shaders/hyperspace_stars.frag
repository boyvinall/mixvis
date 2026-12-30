#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Travel speed
uniform float uParam2; // Star trail length (0 = pinpoint stars, 1 = long warp trails)
uniform float uParam3; // Star color temperature (cool blue/white <-> cyan/magenta)

const float TAU = 6.28318530718;

float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

vec2 hash21(float p) {
    vec3 p3 = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

// Distance from point p to line segment a-b, returning (distance, t in [0..1]).
vec2 distToSegment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return vec2(length(pa - ba * h), h);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Very subtle banking drift so travel feels alive without dizzying roll.
    float bank = 0.06 * sin(uTime * 0.21);
    float cb = cos(bank), sb = sin(bank);
    p = mat2(cb, -sb, sb, cb) * p;

    float baseSpeed = 0.42;
    // uParam2 == 0 gives crisp travelling pinpoint stars; higher values stretch radial trails.
    float trailAmt = clamp(uParam2, 0.0, 1.0) * (0.38 + 0.22 * uBeat);

    vec3 col = vec3(0.008, 0.010, 0.024);

    // Deep subtle galactic center glow at vanishing point.
    float r = length(p);
    col += mix(vec3(0.12, 0.22, 0.42), vec3(0.28, 0.10, 0.36), uParam3)
         * exp(-r * 3.8) * (0.28 + 0.25 * uMid);

    // 160 deterministic 3D stars hurtling straight past the camera along -Z.
    const int STAR_COUNT = 160;
    for (int i = 0; i < STAR_COUNT; i++) {
        float fi = float(i) + 1.0;
        vec2 rnd = hash21(fi * 17.31);
        float ang = rnd.x * TAU;
        // Distribute stars cleanly from near the vanishing point out to the edges.
        float spread = mix(0.05, 1.35, rnd.y);
        vec2 starXY = vec2(cos(ang), sin(ang)) * spread;

        // Loop depth z smoothly from far (1.0) to past the camera (0.04).
        // Keep speed constant with respect to uTime so uParam1 drift never causes
        // huge velocity spikes / jitter at large timestamps.
        float phase = hash11(fi * 91.7);
        float zNow = 1.0 - fract(phase + uTime * baseSpeed * (0.35 + 0.35 * hash11(fi * 13.7)) + uParam1 * 0.12);
        zNow = max(zNow, 0.045);

        vec2 pHead = starXY / zNow;
        // Skip stars well outside the viewport for speed.
        if (abs(pHead.x) > 2.4 || abs(pHead.y) > 1.6) {
            continue;
        }

        // Fade smoothly as stars emerge in the distance and brighten as they approach.
        float fade = smoothstep(1.0, 0.72, zNow) * smoothstep(0.045, 0.14, zNow);
        float brightness = (0.45 + 0.75 * hash11(fi * 53.1)) * fade * (0.85 + 0.25 * uBass);
        float size = mix(0.005, 0.020, 1.0 - zNow) * (0.85 + 0.30 * uBeat + 0.20 * uParam1);

        // Star color temperature.
        float huePick = hash11(fi * 29.4);
        vec3 classicCol = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.94, 0.82), huePick);
        vec3 neonCol    = mix(vec3(0.28, 0.92, 1.0), vec3(1.0, 0.38, 0.88), huePick);
        vec3 starCol    = mix(classicCol, neonCol, uParam3);

        // Head glow (pinpoint star).
        float dHead = length(p - pHead);
        float headGlow = exp(-dHead / max(size, 0.002));
        float sparkle = 1.0 + 0.35 * uHigh * sin(uTime * 5.0 + fi * 3.7);
        col += mix(starCol, vec3(1.0), 0.55) * headGlow * brightness * sparkle * 0.95;

        // Optional outward-facing motion trail back toward the vanishing point (larger z).
        if (trailAmt > 0.005) {
            float zTail = zNow + trailAmt * (0.28 + 0.72 * zNow);
            vec2 pTail = starXY / zTail;
            vec2 seg = distToSegment(p, pTail, pHead);
            // Taper smoothly from 0 at tail (t=0) to 1 at star head (t=1).
            float trailFade = pow(seg.y, 1.9);
            float trailWidth = max(size * 0.48, 0.0018);
            float trailGlow = exp(-seg.x / trailWidth) * trailFade;
            col += starCol * trailGlow * brightness * (0.55 + 0.65 * uParam2);
        }
    }

    col = col / (1.0 + col * 0.42);
    FragColor = vec4(col, 1.0);
}
