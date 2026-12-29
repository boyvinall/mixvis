#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Corona turbulence intensity
uniform float uParam2; // Flare radius scale
uniform float uParam3; // Plasma temperature (amber/gold <-> cyan/violet)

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
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p *= 2.05;
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = length(p);
    float a = atan(p.y, p.x);

    float sunR = mix(0.28, 0.44, uParam2) + 0.05 * uBass;
    float turb = mix(0.6, 1.5, uParam1);

    // Swirling solar surface granulation.
    float surfNoise = fbm(p * 4.5 + vec2(uTime * 0.28, -uTime * 0.19));
    // Radial coronal flares erupting outward.
    vec2 rayCoord = vec2(cos(a), sin(a)) * 2.2 + vec2(uTime * 0.18, r * 2.0 - uTime * 0.85);
    float coronaNoise = fbm(rayCoord * (1.2 + 0.6 * turb));
    float spikes = pow(max(coronaNoise, 0.0), 1.8) * exp(-max(r - sunR, 0.0) * (3.2 - 0.8 * uBeat));

    vec3 warmCore = vec3(1.0, 0.96, 0.78);
    vec3 warmMid  = vec3(1.0, 0.42, 0.08);
    vec3 warmEdge = vec3(0.72, 0.08, 0.02);

    vec3 coolCore = vec3(0.86, 0.98, 1.0);
    vec3 coolMid  = vec3(0.22, 0.62, 1.0);
    vec3 coolEdge = vec3(0.45, 0.10, 0.78);

    vec3 coreCol = mix(warmCore, coolCore, uParam3);
    vec3 midCol  = mix(warmMid, coolMid, uParam3);
    vec3 edgeCol = mix(warmEdge, coolEdge, uParam3);

    vec3 col = vec3(0.015, 0.01, 0.025);

    // Coronal glow and erupting flame plumes.
    float halo = exp(-max(r - sunR, 0.0) * 5.2);
    col += mix(edgeCol, midCol, halo) * (halo * 0.75 + spikes * (1.35 + 0.85 * uBeat));

    // Beat shockwave ring expanding from surface.
    float shockR = sunR + fract(uTime * 0.45) * 0.9;
    float shock = exp(-abs(r - shockR) * 26.0) * (1.0 - fract(uTime * 0.45)) * (0.25 + 0.65 * uHigh);
    col += midCol * shock;

    // Bright boiling photosphere disc.
    float disc = smoothstep(sunR + 0.03, sunR - 0.02, r);
    float limb = smoothstep(sunR, sunR * 0.25, r);
    vec3 sunCol = mix(midCol, coreCol, clamp(limb * 0.65 + surfNoise * 0.55, 0.0, 1.0));
    col = mix(col, sunCol * (1.1 + 0.35 * uMid), disc);

    col = col / (1.0 + col * 0.42);
    FragColor = vec4(col, 1.0);
}
