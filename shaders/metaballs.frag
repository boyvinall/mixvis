#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Blob radius scale
uniform float uParam2; // Orbit spread
uniform float uParam3; // Palette phase offset

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.38, 0.58);
    vec3 b = vec3(0.50, 0.42, 0.40);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.82, 0.18, 0.52);
    return a + b * cos(6.28318 * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float t = uTime * 0.65;
    float field = 0.0;
    vec2 grad = vec2(0.0);
    vec3 colorSum = vec3(0.0);

    for (float i = 0.0; i < 6.0; i++) {
        float phase = i * 1.0471975;
        vec2 center = vec2(
            sin(t * (0.62 + 0.08 * i) + phase) * (0.42 + 0.34 * uParam2 + 0.16 * uMid),
            cos(t * (0.48 + 0.11 * i) - phase * 1.3) * (0.32 + 0.24 * uParam2 + 0.13 * uMid)
        );
        float radius = (0.18 + 0.10 * uParam1) + 0.07 * sin(t * 1.1 + i * 2.3) + 0.08 * uBass;
        vec2 d = p - center;
        float dist2 = max(dot(d, d), 0.002);
        float contrib = (radius * radius) / dist2;

        field += contrib;
        grad += -2.0 * contrib * d / dist2;
        colorSum += palette(i * 0.17 + uTime * 0.08 + uParam3 + 0.2 * uHigh) * contrib;
    }

    vec3 avgCol = colorSum / max(field, 0.001);
    vec3 col = vec3(0.02, 0.015, 0.05) + avgCol * smoothstep(0.25, 1.1, field) * 0.22;

    // Liquid membrane surface with fake 3D specular highlight from field gradient.
    float surface = smoothstep(0.95, 1.18, field);
    float rim = smoothstep(0.82, 1.05, field) - smoothstep(1.05, 1.45, field);

    vec3 n = normalize(vec3(-grad * 0.12, 1.0));
    vec3 l1 = normalize(vec3(0.6, 0.7, 0.9));
    vec3 l2 = normalize(vec3(-0.7, -0.4, 0.7));
    float spec1 = pow(max(dot(n, l1), 0.0), 20.0);
    float spec2 = pow(max(dot(n, l2), 0.0), 12.0);
    float fresnel = pow(1.0 - max(n.z, 0.0), 3.0);

    vec3 bodyCol = avgCol * (0.35 + 0.65 * max(dot(n, l1), 0.0));
    bodyCol += vec3(0.95, 0.92, 1.0) * spec1 * (0.55 + 0.55 * uHigh);
    bodyCol += palette(uTime * 0.15 + 0.5) * (spec2 * 0.45 + fresnel * 0.7);

    col = mix(col, bodyCol, surface);
    col += avgCol * rim * (0.65 + 0.9 * uBeat);

    col = col / (1.0 + col * 0.35);
    col *= clamp(1.16 - 0.30 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
