#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Tunnel curvature / sway amplitude
uniform float uParam2; // Ribbon streak density & glow
uniform float uParam3; // Palette (1974 prism blue/magenta/cyan <-> fiery golden/violet)

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.42, 0.52);
    vec3 b = vec3(0.52, 0.48, 0.46);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = mix(vec3(0.05, 0.35, 0.68), vec3(0.00, 0.18, 0.48), uParam3);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    // Classic 1974 Tom Baker slit-scan tunnel sway.
    float sway = mix(0.06, 0.24, uParam1);
    vec2 c = vec2(sin(uTime * 0.48) * sway, cos(uTime * 0.36) * sway * 0.65);
    vec2 p = uv - c;

    float r = max(length(p), 0.035);
    float ang = atan(p.y, p.x);

    // Iconic polar tunnel perspective (constant uTime multiplier -> smooth at any mix timestamp).
    float z = 1.15 / (r + 0.08) + uTime * 1.85;
    float twist = ang + 0.55 * sin(z * 0.25) + uTime * 0.22;

    // Seamless periodic angle coordinates so there is zero atan() wrap seam.
    float bandA = 0.5 + 0.5 * sin(twist * 12.0 + sin(z * 0.9) * 1.4);
    float bandB = 0.5 + 0.5 * cos(twist * 24.0 - z * 1.6);
    float slit = pow(bandA, mix(3.2, 6.0, uParam2)) + 0.65 * pow(bandB, 7.0);

    // Fast radial slit-scan streaks hurtling outward from the center throat.
    float zStreak = 0.5 + 0.5 * sin(z * 3.8 + sin(twist * 6.0) * 1.2);
    float ribbons = slit * (0.42 + 0.85 * pow(zStreak, 1.6));

    // Secondary prism echo ring for vintage optical slit-scan smear.
    float echo = pow(0.5 + 0.5 * sin(twist * 6.0 + z * 0.55), 5.0) * (0.45 + 0.55 * uMid);

    // Periodic trig terms keep palette sampling completely seamless across atan()'s +/-pi wrap.
    vec3 colA = palette(z * 0.14 + sin(twist) * 0.35 + uTime * 0.04);
    vec3 colB = palette(z * 0.10 - cos(twist * 2.0) * 0.28 + 0.42 + uHigh * 0.18);

    vec3 col = vec3(0.015, 0.012, 0.045);
    col += colA * ribbons * (0.68 + 0.42 * uBass + 0.35 * uBeat);
    col += colB * echo * (0.35 + 0.40 * uMid);

    // White-hot vanishing point throat rushing into the camera.
    float throat = exp(-r * 3.6) * (0.75 + 0.65 * uBass + 0.45 * uBeat);
    vec3 throatCol = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.86, 0.58), uParam3);
    col += throatCol * throat;

    // Outer optical streak vignette & subtle analog horizontal scanline texture.
    float scan = 0.94 + 0.06 * sin(vUV.y * uResolution.y * 1.5);
    col *= scan;

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.14 - 0.22 * dot(uv, uv), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
