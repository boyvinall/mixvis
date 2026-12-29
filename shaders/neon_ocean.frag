#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Wave choppiness / height
uniform float uParam2; // Forward travel speed
uniform float uParam3; // Sky & reflection palette shift

const float TAU = 6.28318530718;

float waveHeight(vec2 p, float t) {
    float h = 0.0;
    float amp = mix(0.18, 1.85, uParam1) + 0.15 * uBass;
    h += sin(p.x * 0.85 + t * 1.4) * cos(p.y * 0.65 - t * 1.1) * 0.45;
    h += sin(p.x * 1.9 - p.y * 1.1 + t * 2.1) * 0.22;
    h += cos(p.x * 3.4 + p.y * 2.6 - t * 2.8) * 0.10;
    return h * amp;
}

vec3 calcNormal(vec2 p, float t) {
    float e = 0.06;
    float hL = waveHeight(p - vec2(e, 0.0), t);
    float hR = waveHeight(p + vec2(e, 0.0), t);
    float hD = waveHeight(p - vec2(0.0, e), t);
    float hU = waveHeight(p + vec2(0.0, e), t);
    return normalize(vec3(hL - hR, 2.0 * e, hD - hU));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 horizonCol = mix(vec3(0.95, 0.22, 0.62), vec3(0.18, 0.78, 1.0), uParam3);
    vec3 zenithCol  = mix(vec3(0.05, 0.02, 0.16), vec3(0.02, 0.08, 0.20), uParam3);
    vec3 accentCol  = mix(vec3(0.15, 0.92, 1.0), vec3(1.0, 0.42, 0.85), uParam3);

    float horizon = 0.06;
    vec3 col;

    if (uv.y >= horizon) {
        // Sky gradient with glowing moon/sun disc on horizon.
        float skyT = clamp((uv.y - horizon) / 1.0, 0.0, 1.0);
        col = mix(horizonCol * 0.85, zenithCol, pow(skyT, 0.65));

        vec2 sunPos = vec2(0.0, horizon + 0.14);
        float sd = length(uv - sunPos);
        float disc = smoothstep(0.24, 0.22, sd);
        float halo = exp(-sd * 4.5) * (0.55 + 0.45 * uBeat);
        col += mix(vec3(1.0, 0.92, 0.85), horizonCol, 0.35) * disc * 1.1;
        col += horizonCol * halo * 0.75;
    } else {
        // Ray-plane ocean projection.
        float speed = mix(1.4, 3.8, uParam2);
        float t = uTime * speed;
        float depth = horizon - uv.y;
        float z = 1.4 / max(depth, 0.018);
        vec2 wp = vec2(uv.x * z * 0.85, z + t);

        vec3 n = calcNormal(wp, t * 0.65);
        vec3 viewDir = normalize(vec3(uv.x, uv.y - horizon, -1.2));
        vec3 lightDir = normalize(vec3(0.0, 0.24, 1.0));

        float fresnel = pow(1.0 - max(dot(n, -viewDir), 0.0), 3.0);
        vec3 halfDir = normalize(lightDir - viewDir);
        float spec = pow(max(dot(n, halfDir), 0.0), 42.0 - 16.0 * uBeat);

        // Crest neon foam lines.
        float h = waveHeight(wp, t * 0.65);
        float foam = smoothstep(0.22, 0.58, h) * (0.45 + 0.55 * uHigh);

        vec3 deepWater = vec3(0.01, 0.025, 0.08);
        col = mix(deepWater, horizonCol * 0.65, fresnel * 0.9);
        col += mix(horizonCol, vec3(1.0, 0.95, 1.0), 0.5) * spec * (1.1 + 0.35 * uBeat);
        col += accentCol * foam * 0.65;

        // Atmospheric horizon mist blending ocean smoothly into sky.
        float fog = exp(-depth * 7.5);
        col = mix(col, horizonCol * (0.7 + 0.3 * uMid), fog);
    }

    // Horizon bloom seam.
    float seam = exp(-abs(uv.y - horizon) * 32.0) * (0.35 + 0.35 * uBeat);
    col += mix(horizonCol, vec3(1.0), 0.3) * seam;

    col = col / (1.0 + col * 0.40);
    FragColor = vec4(col, 1.0);
}
