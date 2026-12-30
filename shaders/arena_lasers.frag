#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Laser sweep amplitude
uniform float uParam2; // Haze density
uniform float uParam3; // Beam color mix (cyan <-> magenta)

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

float beam(vec2 p, vec2 origin, float angle, float width) {
    vec2 dir = vec2(cos(angle), sin(angle));
    vec2 rel = p - origin;
    float along = dot(rel, dir);
    if (along < 0.0) return 0.0;
    float perp = abs(rel.x * dir.y - rel.y * dir.x);
    float core = exp(-perp / max(width, 0.002));
    float falloff = exp(-along * 0.48);
    return core * falloff;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Atmospheric stage haze.
    float hazeNoise = noise(p * 2.6 + vec2(uTime * 0.18, -uTime * 0.12));
    float haze = mix(0.18, 1.30, uParam2) * (0.45 + 0.85 * hazeNoise);
    vec3 coolCol = vec3(0.08, 0.94, 1.00);
    vec3 midCol  = vec3(0.95, 0.18, 0.78);
    vec3 warmCol = vec3(1.00, 0.56, 0.10);
    vec3 primaryCol = uParam3 < 0.5
        ? mix(coolCol, midCol, uParam3 * 2.0)
        : mix(midCol, warmCol, (uParam3 - 0.5) * 2.0);
    vec3 secondaryCol = uParam3 < 0.5
        ? mix(vec3(0.12, 1.00, 0.62), coolCol, uParam3 * 2.0)
        : mix(coolCol, vec3(1.00, 0.18, 0.34), (uParam3 - 0.5) * 2.0);

    vec3 fogTint = mix(vec3(0.01, 0.012, 0.03), primaryCol * 0.16, clamp(haze * 0.55, 0.0, 1.0));
    vec3 col = mix(vec3(0.01, 0.012, 0.03), fogTint, 1.0 - smoothstep(-1.0, 1.0, p.y));

    // Organic, less predictable mode switching between sweeping array and arena fan curtains.
    float cycle = uTime / 14.0;
    float cycleIdx = floor(cycle);
    float soloPhase = fract(cycle);
    float rStart = hash(vec2(cycleIdx, 3.7));
    float rDur   = hash(vec2(cycleIdx, 11.3));
    float rFade  = hash(vec2(cycleIdx, 23.1));
    float rCount = hash(vec2(cycleIdx, 37.9));
    float rSkip  = hash(vec2(cycleIdx, 53.7));

    float soloStart = mix(0.14, 0.56, rStart);
    float soloEnd   = min(0.96, soloStart + mix(0.26, 0.58, rDur));
    float fadeW     = mix(0.018, 0.085, rFade);
    float soloMix   = smoothstep(soloStart, soloStart + fadeW, soloPhase)
                    * (1.0 - smoothstep(soloEnd - fadeW, soloEnd, soloPhase));
    // Occasionally skip a cycle so the array holds longer for variety.
    if (rSkip < 0.14) soloMix = 0.0;
    float arrayGain = 1.0 - 0.85 * soloMix;

    // Pick 2 or 3 of the 6 existing truss lasers to morph into wide-arc fan curtains.
    float pick0 = floor(hash(vec2(cycleIdx, 71.3)) * 2.0);        // 0 or 1 (left side)
    float pick1 = 4.0 + floor(hash(vec2(cycleIdx, 83.9)) * 2.0);  // 4 or 5 (right side)
    float pick2 = rCount >= 0.48
        ? (2.0 + floor(hash(vec2(cycleIdx, 97.1)) * 2.0))         // 2 or 3 (center)
        : -1.0;
    float multiScale = pick2 >= 0.0 ? 0.72 : 0.88;

    // Precompute billowing smoke wisps only when fan mode is active.
    float smokeWisp = 0.0;
    if (soloMix > 0.001) {
        float smoke1 = noise(p * 3.1 + vec2(uTime * 0.24, -uTime * 0.14));
        float smoke2 = noise(p * 6.4 - vec2(uTime * 0.18, uTime * 0.22));
        smokeWisp = 0.48 + 0.85 * (smoke1 * 0.65 + smoke2 * 0.35);
    }
    float stepChase = uTime * 140.0;

    // Sweeping arena laser array from top truss; chosen emitters open into volumetric fans.
    float width = 0.010 + 0.008 * uBass;
    float sweepAmp = mix(0.10, 1.15, uParam1) + 0.10 * uMid;
    for (float i = 0.0; i < 6.0; i++) {
        float x = mix(-1.25, 1.25, i / 5.0);
        vec2 origin = vec2(x, 1.08);
        float sweep = -1.570796 + sin(uTime * (0.75 + 0.14 * i) + i * 1.1) * sweepAmp;
        vec3 lCol = mod(i, 2.0) < 0.5 ? primaryCol : secondaryCol;

        bool isFan = (i == pick0) || (i == pick1) || (i == pick2);
        float fanMix = isFan ? soloMix : 0.0;
        float singleGain = isFan ? (1.0 - fanMix) : arrayGain;

        // Single-beam sweep fades out smoothly as selected lasers expand into fans.
        if (singleGain > 0.001) {
            float b = beam(p, origin, sweep, width);
            col += lCol * b * singleGain * (0.35 + haze * 0.85) * (0.58 + 0.28 * uBeat);
        }

        // Bright truss emitter diode.
        float emitter = exp(-length(p - origin) * 14.0);
        col += lCol * emitter * (0.18 + 0.82 * max(singleGain, fanMix)) * (0.65 + 0.35 * uHigh);

        // Selected existing laser morphs from its live sweep beam into a wide-arc volumetric fan.
        if (fanMix > 0.001) {
            float targetSpan = (i == pick2)
                ? (1.0472 + 0.08 * sin(uTime * 0.31 + i))  // center: ~120 deg full arc
                : (0.86 + 0.12 * sin(uTime * 0.33 + i));   // outer: wide asymmetric fan
            // Smoothly open from a razor-thin single beam to the full arc width.
            float wideSpan = mix(0.025, targetSpan, smoothstep(0.0, 1.0, fanMix));
            float baseAng = sweep;

            vec2 sRel = p - origin;
            float sDist = length(sRel);
            float sAng = atan(sRel.y, sRel.x);
            float dAng = mod(sAng - baseAng + 3.14159265, 6.28318530) - 3.14159265;
            float fanNorm = dAng / max(wideSpan, 0.02);

            float fanMask = smoothstep(wideSpan + 0.025, wideSpan - 0.008, abs(dAng));
            float distFade = exp(-sDist * 0.42) * smoothstep(0.0, 0.04, sDist);

            // Edge-to-core arena color gradient (electric edges -> glowing cool blue/cyan body).
            vec3 edgeCol = (i == pick2) ? vec3(0.55, 0.90, 1.00) : lCol;
            vec3 bodyCol = (i == pick2) ? vec3(0.14, 0.42, 1.00) : mix(secondaryCol, vec3(0.10, 0.42, 1.00), 0.55);
            float edgeProx = smoothstep(0.15, 0.98, abs(fanNorm));
            vec3 fanCol = mix(bodyCol, edgeCol, edgeProx * 0.85);

            // Translucent smoke-lit sheet filling the cone.
            float sheet = fanMask * distFade * smokeWisp * (0.34 + 0.48 * haze);
            col += fanCol * sheet * (0.72 + 0.32 * uBeat) * fanMix * multiScale;

            // Dense razor-thin radial rays packed evenly across the cone.
            const float RAY_COUNT = 26.0;
            float rayPhase = (fanNorm * 0.5 + 0.5) * RAY_COUNT;
            float rayFine = pow(0.5 + 0.5 * cos(rayPhase * 6.2831853 + i * 1.7), 12.0);
            float raySub  = pow(0.5 + 0.5 * cos(rayPhase * 12.5663706 - uTime * 2.5), 16.0) * 0.45;
            float chasePos = abs(mod(stepChase * 0.06 + i * 0.29, 2.0) - 1.0) * 2.0 - 1.0;
            float chaseGlow = exp(-abs(fanNorm - chasePos) * 5.5);
            float rays = (rayFine + raySub) * fanMask * distFade * (0.55 + 0.85 * smokeWisp);
            col += mix(fanCol, vec3(0.95, 1.0, 0.98), 0.42 + 0.35 * chaseGlow)
                 * rays * (0.55 + 0.95 * chaseGlow) * (0.70 + 0.40 * uBeat) * fanMix * multiScale;

            // Sharp bright outer edge beams defining the opening triangle cone.
            float leftEdge  = beam(p, origin, baseAng - wideSpan, width * 0.72);
            float rightEdge = beam(p, origin, baseAng + wideSpan, width * 0.72);
            float edges = (leftEdge + rightEdge) * (0.85 + 0.35 * uBeat);
            col += mix(edgeCol, vec3(1.0), 0.48) * edges * fanMix * multiScale;

            // Intense white-hot emitter flare at the fan apex.
            float emitterCore = exp(-sDist * 26.0);
            float emitterHalo = exp(-sDist * 7.5);
            col += vec3(0.96, 0.99, 1.0) * emitterCore * 1.45 * fanMix;
            col += edgeCol * emitterHalo * 0.52 * fanMix * (0.85 + 0.40 * uHigh);
        }
    }

    // Horizon wash on strong beats.
    float horizon = exp(-abs(p.y + 0.25) * 6.5) * (0.18 + 0.28 * uBeat);
    col += mix(primaryCol, secondaryCol, 0.5 + 0.5 * sin(uTime * 0.5)) * horizon * haze * (0.45 + 0.55 * arrayGain);

    // Crossed upward scan beams from stage floor.
    float floorAmp = mix(0.08, 0.72, uParam1);
    for (float j = 0.0; j < 2.0; j++) {
        float side = j == 0.0 ? -1.0 : 1.0;
        vec2 origin = vec2(side * 1.35, -1.05);
        float ang = (side < 0.0 ? 0.65 : 2.49) + sin(uTime * 0.9 + j * 2.0) * floorAmp;
        float b = beam(p, origin, ang, width * 1.3);
        col += secondaryCol * b * arrayGain * (0.35 + haze * 0.85) * (0.45 + 0.30 * uMid);
    }

    col = col / (1.0 + col * 0.45);
    col *= clamp(1.16 - 0.26 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
