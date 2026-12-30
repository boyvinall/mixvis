#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Grid speed multiplier
uniform float uParam2; // Sun size
uniform float uParam3; // Palette hue balance (cyan <-> magenta)

float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
}

// Audio-reactive retro neon perspective grid with glowing horizon sun and starfield.
void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;

    float horizon = 0.04;
    vec3 skyTop = vec3(0.02, 0.01, 0.07);
    vec3 skyBot = vec3(0.14, 0.03, 0.22);
    float skyT = clamp((uv.y - horizon) / 0.55, 0.0, 1.0);
    vec3 col = mix(skyBot, skyTop, skyT);

    if (uv.y >= horizon) {
        // Subtle twinkling starfield driven by high frequencies.
        vec2 starCell = floor(uv * 55.0);
        vec2 starF = fract(uv * 55.0) - 0.5;
        float starSeed = hash21(starCell);
        if (starSeed > 0.96) {
            float d = length(starF);
            float twinkle = 0.5 + 0.5 * sin(uTime * 3.0 + starSeed * 62.83);
            col += vec3(0.8, 0.9, 1.0) * smoothstep(0.14, 0.0, d) * twinkle * (0.4 + 0.8 * uHigh);
        }

        // Retro synthwave sun sitting above the horizon, pulsing with bass/beat.
        float sunRadius = mix(0.09, 0.30, uParam2) + 0.02 * uBass + 0.012 * uBeat;
        vec2 sunCenter = vec2(0.0, horizon + sunRadius * 0.82);
        float sunDist = length(uv - sunCenter);
        float sunHalo = exp(-sunDist * mix(7.0, 3.8, uParam2)) * (0.45 + 0.35 * uBeat);
        col += mix(vec3(1.0, 0.2, 0.55), vec3(1.0, 0.65, 0.15), 0.5) * sunHalo;

        if (sunDist < sunRadius) {
            float grad = clamp((uv.y - (sunCenter.y - sunRadius)) / (2.0 * sunRadius), 0.0, 1.0);
            vec3 sunCol = mix(vec3(1.0, 0.15, 0.55), vec3(1.0, 0.9, 0.2), grad);
            float stripeY = (uv.y - horizon) / (sunRadius * 1.4);
            float stripeMask = smoothstep(0.08, 0.16, abs(fract(stripeY * 7.0 - uTime * 0.25) - 0.5) - (1.0 - grad) * 0.28);
            col = mix(col, sunCol, stripeMask * smoothstep(sunRadius, sunRadius - 0.008, sunDist));
        }
    } else {
        // Dark reflective floor with anti-aliased perspective grid.
        col = vec3(0.02, 0.01, 0.06);
        float z = 0.35 / (horizon - uv.y + 0.001);
        // Keep uTime multiplier constant so uParam1 drift never whip-scrolls at large uTime.
        vec2 gridUV = vec2(uv.x * z, z + uTime * 1.4 + uParam1 * 0.8);
        vec2 fw = max(fwidth(gridUV), vec2(0.001));
        vec2 g = abs(fract(gridUV - 0.5) - 0.5) / fw;
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        float fade = exp(-0.075 * z);
        vec3 neon = mix(vec3(0.08, 0.9, 1.0), vec3(1.0, 0.15, 0.78), clamp(0.2 + 0.6 * uParam3 + 0.35 * uMid, 0.0, 1.0));
        col += neon * line * fade * (0.9 + 0.75 * uBeat);

        // Subtle cyan/magenta horizon fog glow.
        float distFade = exp(-abs(uv.y - horizon) * 18.0);
        col += mix(vec3(1.0, 0.18, 0.65), vec3(0.15, 0.85, 1.0), 0.35 + 0.35 * sin(uTime * 0.4)) * distFade * (0.4 + 0.35 * uBass);
    }

    // Bright horizon seam line.
    float seam = exp(-abs(uv.y - horizon) * 140.0);
    col += vec3(1.0, 0.45, 0.85) * seam * (0.7 + 0.6 * uBeat);

    FragColor = vec4(col, 1.0);
}
