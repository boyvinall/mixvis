#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Outer ring bar count density
uniform float uParam2; // Rotation speed multiplier
uniform float uParam3; // Hue balance (cyan <-> magenta)

const float TAU = 6.28318530718;

float eqChannel(vec2 p) {
    float r = length(p);
    float a = atan(p.y, p.x);
    float rotSpeed = 0.18 + 0.45 * uParam2;

    // Inner pulsing core ring.
    float coreR = 0.24 + 0.08 * uBass + 0.04 * uBeat;
    float core = exp(-abs(r - coreR) * 42.0);

    // Mid-layer rotating segmented HUD arcs.
    float arcA = a + uTime * rotSpeed;
    float seg = smoothstep(0.05, 0.22, sin(arcA * 6.0));
    float arc = exp(-abs(r - (0.42 + 0.04 * uMid)) * 36.0) * seg;

    // Outer polar equalizer bars.
    float barCount = floor(mix(24.0, 56.0, uParam1) + 0.5);
    float ba = a - uTime * rotSpeed * 0.6;
    float cell = fract(ba * barCount / TAU);
    float barMask = smoothstep(0.18, 0.28, cell) * smoothstep(0.82, 0.72, cell);
    float barIdx = floor(ba * barCount / TAU);
    float amp = 0.06 + 0.18 * uBass * abs(sin(barIdx * 1.7 + uTime * 3.0))
              + 0.14 * uMid * abs(cos(barIdx * 2.9 - uTime * 4.2))
              + 0.09 * uHigh * abs(sin(barIdx * 5.3 + uTime * 6.1));
    float barStart = 0.50;
    float bars = barMask * smoothstep(barStart, barStart + 0.015, r) * smoothstep(barStart + amp, barStart + amp - 0.015, r);

    // Expanding beat shockwave ring.
    float shockR = fract(uTime * 0.55) * 1.25;
    float shock = exp(-abs(r - shockR) * 28.0) * (1.0 - shockR / 1.25) * (0.25 + 0.40 * uBeat);

    return core * (0.85 + 0.30 * uBeat) + arc * 0.75 + bars * 1.15 + shock * 0.75;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Subtle RGB chromatic aberration on beats.
    float shift = 0.004 + 0.014 * uBeat;
    vec2 dir = normalize(p + vec2(0.0001));
    float cr = eqChannel(p + dir * shift);
    float cg = eqChannel(p);
    float cb = eqChannel(p - dir * shift);

    vec3 c1 = mix(vec3(0.08, 0.90, 1.0), vec3(1.0, 0.22, 0.72), uParam3);
    vec3 c2 = mix(vec3(1.0, 0.28, 0.78), vec3(0.22, 1.0, 0.72), uParam3);
    vec3 col = vec3(0.012, 0.012, 0.032);
    col += vec3(cr * c2.r + cg * c1.r, cg * 0.85 + cr * 0.25, cb * c1.b + cg * 0.35);

    col = col / (1.0 + col * 0.45);
    col *= clamp(1.18 - 0.30 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
