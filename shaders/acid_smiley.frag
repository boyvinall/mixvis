#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Sunburst ray count & rotation speed
uniform float uParam2; // Acid melt / drip wobble intensity
uniform float uParam3; // Palette shift (acid yellow/magenta/black <-> UV lime/cyan/violet)

const float PI  = 3.14159265359;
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

// Signed distance to a capsule between a and b with radius r.
float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
    vec2 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    return length(pa - ba * h) - r;
}

// Signed distance to a thick circular arc centered at origin with radius rad,
// spanning [-halfAngle, halfAngle] around the negative Y axis (smile curve).
float sdSmileArc(vec2 p, float rad, float halfAngle, float thick) {
    vec2 q = vec2(abs(p.x), -p.y); // fold left/right, flip so arc bisector points to +Y
    // Compute distance to arc centered around (0, rad) in q-space.
    vec2 endPt = vec2(sin(halfAngle), cos(halfAngle)) * rad;
    float k = (q.x * endPt.y > q.y * endPt.x) ? length(q - endPt) : abs(length(q) - rad);
    return k - thick;
}

// Evaluate the classic acid house smiley mask (returns: x = face, y = features cutout).
vec2 smileySDF(vec2 p, float meltAmt) {
    float beatBounce = 1.0 + 0.055 * uBass + 0.04 * uBeat;
    vec2 q = p / beatBounce;

    // Gentle liquid wobble only on the lower half so the top stays a clean bold circle.
    float lowerWobbleMask = smoothstep(0.08, -0.26, q.y);
    float wave = sin(q.x * 16.0 + uTime * 3.2) * 0.014 * meltAmt * (0.6 + 0.8 * uMid) * lowerWobbleMask;
    q.y += wave;

    // Slight rocking tilt synced to the groove.
    q *= rot(sin(uTime * 1.45) * (0.08 + 0.06 * uMid));

    // Face disc.
    float faceR = 0.34;
    float dFace = length(q) - faceR;

    // Dripping acid paint tendrils hanging from the lower hemisphere.
    float dDrip = 1e5;
    float lowerMask = smoothstep(0.05, -0.18, q.y) * smoothstep(faceR + 0.05, faceR * 0.65, abs(q.x));
    if (lowerMask > 0.001 && meltAmt > 0.02) {
        for (float i = 0.0; i < 9.0; i++) {
            float fi = i - 4.0;
            float xPos = fi * 0.062 + (hash11(i * 3.17) - 0.5) * 0.02;
            float baseLen = 0.045 + 0.11 * hash11(i * 7.41 + 1.3);
            float pulse = 0.55 + 0.45 * sin(uTime * (1.5 + hash11(i * 11.7) * 1.4) + i * 2.1);
            float dripLen = baseLen * meltAmt * (pulse + 0.45 * uBass);
            float yTop = -sqrt(max(faceR * faceR - xPos * xPos, 0.0)) + 0.02;
            float yBot = yTop - dripLen;
            float rDrip = (0.017 + 0.009 * hash11(i * 5.9)) * (0.7 + 0.45 * meltAmt);
            float dStem = sdCapsule(q, vec2(xPos, yTop), vec2(xPos, yBot), rDrip * 0.72);
            float dDrop = length(q - vec2(xPos, yBot)) - rDrip * 1.25;
            dDrip = min(dDrip, min(dStem, dDrop));
        }
    }

    // Smooth union of face disc and paint drips.
    float k = 0.038;
    float h = clamp(0.5 + 0.5 * (dDrip - dFace) / k, 0.0, 1.0);
    dFace = mix(dDrip, dFace, h) - k * h * (1.0 - h);

    // Oval eyes with slight beat-reactive dilation / wink pulse.
    vec2 eyeL = q - vec2(-0.115, 0.095);
    vec2 eyeR = q - vec2( 0.115, 0.095);
    float eyeSquash = 1.0 + 0.18 * uBeat;
    float dEyeL = length(vec2(eyeL.x * 1.45, eyeL.y * 0.72 / eyeSquash)) - 0.058;
    float dEyeR = length(vec2(eyeR.x * 1.45, eyeR.y * 0.72 / eyeSquash)) - 0.058;
    float dEyes = min(dEyeL, dEyeR);

    // Wide smiling arc.
    vec2 sq = q - vec2(0.0, 0.035);
    float smileRad = 0.215;
    float smileHalf = 1.08 + 0.06 * uBass;
    float dSmile = sdSmileArc(sq, smileRad, smileHalf, 0.026);

    // Cheek creases placed squarely at the left/right tips of the smile arc.
    vec2 tipR = vec2(sin(smileHalf), -cos(smileHalf)) * smileRad;
    vec2 tipL = vec2(-tipR.x, tipR.y);
    vec2 tangR = vec2(cos(smileHalf), sin(smileHalf));
    vec2 normR = vec2(-tangR.y, tangR.x);
    vec2 normL = vec2(-normR.x, normR.y);
    float dCreaseR = sdCapsule(sq, tipR - normR * 0.044, tipR + normR * 0.044, 0.015);
    float dCreaseL = sdCapsule(sq, tipL - normL * 0.044, tipL + normL * 0.044, 0.015);

    float dFeatures = min(min(dEyes, dSmile), min(dCreaseL, dCreaseR));

    return vec2(dFace, dFeatures);
}

// Compute the background sunburst / hypno-spiral flyer layer.
vec3 backgroundLayer(vec2 p, float shift) {
    float r = length(p);
    float ang = atan(p.y, p.x);

    // uParam1 drives ray count (10..26) and rotation speed.
    float rayCount = mix(10.0, 26.0, floor(uParam1 * 5.0 + 0.5) / 5.0);
    float spinSpeed = mix(0.25, 1.15, uParam1);
    float twist = r * (2.6 + 2.2 * sin(uTime * 0.35 + uParam2 * 2.0));

    float rays = sin(ang * rayCount + twist - uTime * spinSpeed * 2.4);
    float rayMask = smoothstep(-0.18, 0.18, rays);

    // Expanding concentric soundwave rings synced to bass.
    float ringFreq = 18.0;
    float rings = sin(r * ringFreq - uTime * 3.8 - uBass * 2.2);
    float ringGlow = pow(max(rings, 0.0), 6.0) * (0.35 + 0.65 * uHigh);

    // Classic 90s flyer palettes: Acid Yellow/Hot Magenta/UV Indigo <-> UV Lime/Cyan/Violet.
    vec3 rayA = mix(vec3(0.95, 0.08, 0.58), vec3(0.05, 0.92, 0.85), shift);
    vec3 rayB = mix(vec3(0.07, 0.02, 0.14), vec3(0.11, 0.02, 0.22), shift);
    vec3 ringCol = mix(vec3(1.00, 0.92, 0.08), vec3(0.55, 1.00, 0.12), shift);

    // Slight radial darkening near edges + energy glow behind the smiley.
    float centerGlow = exp(-r * 2.6) * (0.65 + 0.55 * uBass);
    vec3 col = mix(rayB, rayA * (0.72 + 0.35 * uMid), rayMask * (0.45 + 0.55 * exp(-r * 0.7)));
    col += ringCol * ringGlow * smoothstep(0.25, 1.15, r) * 0.75;
    col += mix(vec3(1.0, 0.75, 0.05), vec3(0.4, 1.0, 0.35), shift) * centerGlow * 0.55;

    // Subtle diagonal halftone dot texture on the dark rays for flyer authenticity.
    vec2 dotGrid = fract(p * 42.0 * rot(0.45)) - 0.5;
    float dotMask = smoothstep(0.24, 0.14, length(dotGrid));
    col += rayA * dotMask * (1.0 - rayMask) * 0.18 * (0.5 + 0.5 * uHigh);

    return col;
}

void main() {
    vec2 uv = vUV;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = uv - 0.5;
    p.x *= aspect;

    float shift = uParam3;
    float meltAmt = 0.25 + 1.05 * uParam2;

    // Beat-driven chromatic aberration / VHS fringe.
    float ca = (0.002 + 0.009 * uBeat + 0.004 * uHigh) * (0.5 + length(p));
    vec2 dir = length(p) > 1e-4 ? normalize(p) : vec2(1.0, 0.0);

    vec3 bg;
    bg.r = backgroundLayer(p + dir * ca, shift).r;
    bg.g = backgroundLayer(p, shift).g;
    bg.b = backgroundLayer(p - dir * ca, shift).b;

    // Evaluate smiley with chromatic fringe for outline energy.
    vec2 sdf = smileySDF(p, meltAmt);
    float dFace = sdf.x;
    float dFeat = sdf.y;

    float aa = 1.5 / max(min(uResolution.x, uResolution.y), 1.0);

    // Classic glossy acid yellow (shifting toward radioactive UV lime at uParam3=1).
    vec3 acidBase = mix(vec3(1.00, 0.89, 0.04), vec3(0.58, 1.00, 0.06), shift);
    vec3 acidDeep = mix(vec3(0.86, 0.56, 0.00), vec3(0.18, 0.72, 0.04), shift);
    vec3 rimCol   = mix(vec3(1.00, 0.20, 0.75), vec3(0.10, 0.95, 1.00), shift);
    vec3 inkCol   = vec3(0.03, 0.015, 0.06);

    // Soft outer UV halo behind the smiley.
    float outerHalo = exp(-max(dFace, 0.0) * (10.0 - 4.0 * uBeat)) * (0.65 + 0.55 * uBass);
    vec3 col = bg + mix(acidBase, rimCol, 0.35) * outerHalo * 0.65;

    // Bold drop shadow to lift the badge off the flyer background.
    float dShadow = smileySDF(p - vec2(0.018, -0.020), meltAmt).x;
    float shadowMask = 1.0 - smoothstep(-aa, 0.025, dShadow);
    col = mix(col, vec3(0.01, 0.0, 0.03), shadowMask * 0.55);

    // Smiley fill with plastic/vinyl badge shading.
    float faceMask = 1.0 - smoothstep(-aa, aa, dFace);
    if (faceMask > 0.001) {
        float grad = clamp((p.y + 0.32) / 0.64, 0.0, 1.0);
        vec3 faceCol = mix(acidDeep, acidBase, grad);

        // Specular highlight arc near top-left.
        vec2 hp = p - vec2(-0.12, 0.16);
        float gloss = smoothstep(0.18, 0.02, length(hp * vec2(1.0, 1.45)));
        faceCol = mix(faceCol, vec3(1.0, 1.0, 0.88), gloss * 0.38);

        // Subtle inner rim light.
        float innerRim = smoothstep(-0.045, -0.006, dFace);
        faceCol = mix(faceCol, rimCol, innerRim * (0.35 + 0.4 * uHigh));

        // Thick graphic black outline around the face perimeter.
        float outline = smoothstep(-0.024, -0.018, dFace);
        faceCol = mix(faceCol, inkCol, outline);

        // Black eyes and smile features.
        float featMask = 1.0 - smoothstep(-aa, aa, dFeat);
        // Thin neon inner spark inside eyes on strong beats.
        float pupilSpark = smoothstep(-0.016, -0.024, dFeat) * uBeat * 0.35;
        vec3 featCol = mix(inkCol, rimCol, pupilSpark * smoothstep(0.0, 0.05, p.y));
        faceCol = mix(faceCol, featCol, featMask);

        col = mix(col, faceCol, faceMask);
    }

    // Subtle VHS scanline shimmer across the frame.
    float scan = 0.94 + 0.06 * sin(uv.y * uResolution.y * 1.15 + uTime * 8.0);
    col *= scan;

    // Beat flash punch (restrained so it stays pleasant to watch).
    col *= 1.0 + 0.14 * uBeat;
    col = clamp(col, 0.0, 1.0);
    FragColor = vec4(col, 1.0);
}
