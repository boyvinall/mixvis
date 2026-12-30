#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uSegTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // (unused) sun now starts mid-screen and sets over 2m30s
uniform float uParam2; // Cloud cover & god-ray intensity
uniform float uParam3; // Sky warmth (golden dawn <-> rose/violet sunrise)

const float TAU = 6.28318530718;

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
        p = m * p * 2.04;
        a *= 0.5;
    }
    return v;
}

vec3 renderSkyAndClouds(vec2 p, vec2 sunPos, float cloudAmt, float warmth, float audioGlow) {
    float h = clamp((p.y + 0.02) / 1.08, 0.0, 1.0);

    // Classic golden dawn palette vs rose/violet sunrise palette.
    vec3 goldZenith = vec3(0.06, 0.11, 0.28);
    vec3 goldMid    = vec3(0.82, 0.34, 0.24);
    vec3 goldHoriz  = vec3(1.00, 0.78, 0.36);

    vec3 roseZenith = vec3(0.09, 0.06, 0.26);
    vec3 roseMid    = vec3(0.76, 0.22, 0.44);
    vec3 roseHoriz  = vec3(1.00, 0.64, 0.42);

    vec3 zenithCol = mix(goldZenith, roseZenith, warmth);
    vec3 midCol    = mix(goldMid,    roseMid,    warmth);
    vec3 horizCol  = mix(goldHoriz,  roseHoriz,  warmth);

    vec3 sky = mix(horizCol, midCol, smoothstep(0.0, 0.38, h));
    sky = mix(sky, zenithCol, smoothstep(0.28, 0.95, h));

    // Sun disc and atmospheric corona.
    vec2 sDiff = p - sunPos;
    float sDist = length(sDiff);
    float sAng = atan(sDiff.y, sDiff.x);
    float sunRad = 0.14 + 0.005 * uBass + 0.003 * uBeat;

    // Crepuscular god rays radiating upward from the sun.
    float rayPattern = pow(0.5 + 0.5 * cos(sAng * 14.0 + sin(uTime * 0.18) * 0.5), 4.0)
                     * 0.65
                     + pow(0.5 + 0.5 * cos(sAng * 26.0 - 0.8), 6.0) * 0.35;
    float rays = rayPattern * exp(-sDist * 1.45) * smoothstep(-0.08, 0.18, sDiff.y)
               * (0.35 + 0.55 * cloudAmt) * (0.75 + 0.35 * uMid + 0.25 * uBeat);

    vec3 sunCol = mix(vec3(1.0, 0.96, 0.78), vec3(1.0, 0.88, 0.76), warmth * 0.5);
    vec3 haloCol = mix(vec3(1.0, 0.68, 0.22), vec3(1.0, 0.46, 0.42), warmth);

    sky += haloCol * exp(-sDist * 2.8) * (0.75 + audioGlow);
    sky += sunCol * exp(-sDist * 8.5) * 0.85;
    sky += mix(haloCol, sunCol, 0.5) * rays * 0.72;

    float disc = smoothstep(sunRad + 0.012, sunRad - 0.008, sDist);
    sky = mix(sky, sunCol * (1.28 + 0.07 * uBeat), disc);

    // Layered drifting clouds with bright sunlit undersides (constant uTime drift -> smooth at 81m+).
    vec2 cuv = vec2(p.x * 1.8 / (h + 0.32), 1.4 / (h + 0.24)) + vec2(uTime * 0.055, uTime * 0.025);
    float c1 = fbm(cuv * vec2(1.0, 1.35));
    float c2 = fbm(cuv * vec2(2.3, 2.8) - vec2(uTime * 0.03, 0.0));
    float density = smoothstep(mix(0.58, 0.36, cloudAmt), 0.86, c1 * 0.72 + c2 * 0.35);
    density *= smoothstep(0.0, 0.16, h) * smoothstep(1.05, 0.55, h);

    vec3 cloudDark = mix(vec3(0.24, 0.14, 0.24), vec3(0.20, 0.11, 0.28), warmth);
    vec3 cloudRim  = mix(vec3(1.00, 0.78, 0.36), vec3(1.00, 0.58, 0.48), warmth);
    float lit = exp(-sDist * 2.1) * (0.85 + 0.35 * uMid);
    vec3 cloudCol = mix(cloudDark, cloudRim, clamp(lit * 1.25 + (1.0 - c1) * 0.35, 0.0, 1.0));
    sky = mix(sky, cloudCol, density * 0.78);

    return sky;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float horizY = -0.18;
    // The sun starts at screen centre once fully visible, then sinks below the water over SINK_SECONDS.
    const float SINK_SECONDS = 150.0;
    float seg = max(uSegTime, 0.0);
    float sink = clamp(seg / SINK_SECONDS, 0.0, 1.0);
    sink = mix(sink, smoothstep(0.0, 1.0, sink), 0.25);
    float sunY = mix(0.0, horizY - 0.17, sink) + 0.012 * sin(seg * 0.035) * (1.0 - sink);
    vec2 sunPos = vec2(sin(seg * 0.018) * 0.14, sunY);
    float cloudAmt = clamp(uParam2, 0.0, 1.0);
    float warmth = clamp(uParam3, 0.0, 1.0);
    float audioGlow = 0.10 * uBass + 0.07 * uBeat;

    vec3 col;
    if (p.y >= horizY) {
        col = renderSkyAndClouds(p - vec2(0.0, horizY), sunPos - vec2(0.0, horizY), cloudAmt, warmth, audioGlow);
    } else {
        // Calm shimmering water reflection below the horizon.
        float wy = horizY - p.y;
        float depth = 1.0 / (wy + 0.055);
        float ripple = sin(depth * 5.2 - uTime * 2.2 + noise(vec2(p.x * 6.0, depth * 1.8)) * 2.4) * 0.018;
        float rippleFine = cos(depth * 11.5 - uTime * 3.1 + p.x * 9.0) * 0.009;
        vec2 rp = vec2(p.x + ripple + rippleFine, wy * (0.92 + 0.08 * sin(depth * 3.0 - uTime * 1.6)));

        vec3 refl = renderSkyAndClouds(rp, sunPos - vec2(0.0, horizY), cloudAmt, warmth, audioGlow);
        // Darken water slightly away from the sun path for realistic contrast.
        float shade = mix(0.32, 0.78, exp(-abs(p.x - sunPos.x) * 2.1));
        col = refl * shade;

        // Crisp smooth golden glitter column shimmering straight toward the viewer (no blocky cells).
        float sparkNoise = noise(vec2(p.x * 18.0 + uTime * 0.4, depth * 5.5 - uTime * 1.8));
        float glitter = exp(-abs(p.x - sunPos.x) * (5.8 - 1.5 * wy))
                      * pow(0.5 + 0.5 * sin(depth * 10.5 - uTime * 3.4 + sparkNoise * 6.28), 6.0)
                      * (0.55 + 0.65 * sparkNoise);
        vec3 glintCol = mix(vec3(1.0, 0.90, 0.58), vec3(1.0, 0.76, 0.62), warmth * 0.45);
        col += glintCol * glitter * (0.55 + 0.55 * uHigh + 0.35 * uBeat);
    }

    // Soft glowing mist right along the horizon line.
    float horizMist = exp(-abs(p.y - horizY) * 18.0);
    col += mix(vec3(1.0, 0.78, 0.38), vec3(1.0, 0.62, 0.48), warmth) * horizMist * (0.28 + 0.20 * uBass);

    col = col / (1.0 + col * 0.36);
    col *= clamp(1.16 - 0.20 * dot(p, p), 0.28, 1.0);
    FragColor = vec4(col, 1.0);
}
