#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Stripe density
uniform float uParam2; // Sphere bulge strength
uniform float uParam3; // Tint shift (monochrome <-> duotone neon)

const float TAU = 6.28318530718;

vec3 palette(float t) {
    vec3 a = vec3(0.50, 0.46, 0.54);
    vec3 b = vec3(0.50, 0.48, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.05, 0.36, 0.68);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Classic Bridget Riley / Vasarely optical sphere bulge distorting undulating stripes.
    float r = length(p);
    float bulge = mix(0.28, 0.85, uParam2) + 0.18 * uBass;
    float sphereMask = smoothstep(0.95, 0.0, r);
    vec2 wp = p * (1.0 - bulge * sphereMask * (0.65 + 0.35 * cos(r * 4.5 - uTime * 1.4)));

    // Subtle sinusoidal ripple wave across the canvas.
    wp.x += 0.12 * sin(wp.y * 5.2 - uTime * 1.6) * (0.65 + 0.45 * uMid);
    wp.y += 0.08 * cos(wp.x * 4.8 + uTime * 1.3);

    float freq = mix(9.0, 22.0, uParam1);
    float stripeA = sin(wp.x * freq * 3.14159);
    float stripeB = sin(wp.y * freq * 3.14159 * (0.85 + 0.25 * sphereMask));
    // Smooth checkerboard inside the sphere, crisp flowing stripes outside.
    float pattern = mix(stripeA, stripeA * stripeB, smoothstep(0.25, 0.72, sphereMask));
    float bw = smoothstep(-0.14, 0.14, pattern);

    vec3 darkCol  = mix(vec3(0.03, 0.03, 0.05), palette(uParam3 + 0.52) * 0.16, uParam3);
    vec3 lightCol = mix(vec3(0.94, 0.94, 0.96), mix(vec3(0.94), palette(uParam3 + r * 0.4 + uTime * 0.08), 0.85), uParam3);
    vec3 col = mix(darkCol, lightCol, bw);

    // Crisp rim highlight wrapping the optical sphere illusion.
    float rim = exp(-abs(r - 0.86) * 28.0) * (0.25 + 0.55 * uBeat);
    col += palette(uParam3 + 0.15) * rim * (0.4 + 0.6 * uHigh);

    col *= clamp(1.12 - 0.20 * dot(p, p), 0.30, 1.0);
    FragColor = vec4(col, 1.0);
}
