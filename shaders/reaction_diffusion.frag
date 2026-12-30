#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1; // Reaction diffusion laplacian spread
uniform float     uParam2; // Advection swirl speed
uniform float     uParam3; // Organic color tint shift
uniform sampler2D uPrevFrame;

vec3 palette(float t, float shift) {
    vec3 coolA = vec3(0.08, 0.92, 0.78);
    vec3 coolB = vec3(0.10, 0.55, 1.00);
    vec3 midA  = vec3(0.95, 0.20, 0.78);
    vec3 midB  = vec3(0.45, 0.22, 1.00);
    vec3 warmA = vec3(1.00, 0.62, 0.14);
    vec3 warmB = vec3(1.00, 0.20, 0.28);

    vec3 a = shift < 0.5 ? mix(coolA, midA, shift * 2.0) : mix(midA, warmA, (shift - 0.5) * 2.0);
    vec3 b = shift < 0.5 ? mix(coolB, midB, shift * 2.0) : mix(midB, warmB, (shift - 0.5) * 2.0);
    return mix(a, b, 0.5 + 0.5 * cos(6.2831853 * t));
}

void main() {
    vec2 px = mix(1.0, 4.0, uParam1) / max(uResolution, vec2(1.0));
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Gentle curl-like advection so patterns grow and drift like ink in water.
    float swirl = mix(0.0008, 0.0055, uParam2) * (0.7 + 0.4 * uMid);
    vec2 flow = vec2(
        sin(vUV.y * 9.0 + uTime * 0.5),
        cos(vUV.x * 9.0 - uTime * 0.4)
    ) * swirl;
    vec2 uv = clamp(vUV + flow, 0.002, 0.998);

    // Multi-tap neighborhood blur vs sharp center.
    vec3 c  = texture(uPrevFrame, uv).rgb;
    vec3 n  = texture(uPrevFrame, uv + vec2(0.0, px.y)).rgb;
    vec3 s  = texture(uPrevFrame, uv - vec2(0.0, px.y)).rgb;
    vec3 e  = texture(uPrevFrame, uv + vec2(px.x, 0.0)).rgb;
    vec3 w  = texture(uPrevFrame, uv - vec2(px.x, 0.0)).rgb;
    vec3 avg = (n + s + e + w) * 0.25;

    // Stable diffusion + bounded edge sharpening (prevents runaway static noise).
    vec3 base = mix(c, avg, mix(0.22, 0.55, uParam1));
    vec3 lap = c - avg;
    vec3 reacted = base + clamp(lap * 0.55, -0.05, 0.05);
    // Balanced persistence so blooms stay vivid without clipping flat white.
    reacted *= 0.960;

    // Inject multiple wide-sweeping audio-reactive "chemical" ripples across the full frame.
    vec3 inject = vec3(0.0);
    for (int i = 0; i < 3; i++) {
        float fi = float(i);
        vec2 seedPos = vec2(
            sin(uTime * (0.39 + 0.11 * fi) + fi * 2.094) * (0.95 + 0.25 * cos(uTime * 0.17 + fi)),
            cos(uTime * (0.31 + 0.09 * fi) + fi * 2.094) * 0.62
        );
        float d = length(p - seedPos);
        float drop = exp(-d * 6.5) * (0.085 + 0.16 * uBeat);
        inject += palette(uTime * 0.09 + fi * 0.22 + d * 0.35, uParam3) * drop;
    }
    float ringR = 0.32 + 0.62 * (0.5 + 0.5 * sin(uTime * 0.42)) + 0.18 * uBass;
    float ring = exp(-abs(length(p) - ringR) * 18.0) * (0.055 + 0.11 * uHigh);
    inject += palette(uTime * 0.07 + 0.35 + length(p) * 0.25, uParam3) * ring;

    // Mild hue-preserving shoulder keeps midtones bright and rolls off peaks cleanly.
    vec3 raw = max(reacted + inject, vec3(0.0));
    float peak = max(raw.r, max(raw.g, raw.b));
    vec3 col = raw * (min(peak, 0.96) / max(peak, 1e-4));
    // Gentle lift so colors stay punchy against the dark canvas.
    col = mix(col, col / (1.0 + col * 0.18) * 1.12, 0.55);

    // Gentle vignette keeps edges tidy and prevents runaway saturation.
    col *= clamp(1.12 - 0.10 * dot(p, p), 0.85, 1.0);
    FragColor = vec4(col, 1.0);
}
