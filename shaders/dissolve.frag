#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform float     uProgress; // 0.0 = full A, 1.0 = full B
uniform int       uMode;     // 0=dissolve, 1=noise_dissolve, 2=radial, 3=wipe, 4=wipe_vertical, 5=wipe_diagonal, 6=zoom_blur, 7=pixelate, 8=swirl, 9=blinds, 10=clock
uniform int       uCount;    // Optional parameter for modes like clock (number of spokes, default 1)
uniform float     uVignette; // 0.0 = off, 1.0 = strong soft edge darkening

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);

    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));

    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

void main() {
    // Flip Y once on GPU so gl.ReadPixels outputs top-left orientation for gg & ffmpeg.
    vec2 uv = vec2(vUV.x, 1.0 - vUV.y);

    vec4 colA;
    vec4 colB;
    float p = clamp(uProgress, 0.0, 1.0);
    float t = smoothstep(0.0, 1.0, p);

    if (uMode == 6) {
        // Zoom-blur punch transition peaking at p = 0.5.
        float mid = sin(p * 3.14159265);
        vec2 c = uv - 0.5;
        vec2 uvA = clamp(0.5 + c * (1.0 - 0.35 * p), 0.0, 1.0);
        vec2 uvB = clamp(0.5 + c * (1.0 + 0.35 * (1.0 - p)), 0.0, 1.0);
        vec4 accA = vec4(0.0);
        vec4 accB = vec4(0.0);
        for (int i = 0; i < 5; i++) {
            float k = (float(i) / 4.0) * 0.14 * mid;
            accA += texture(uTexA, clamp(0.5 + (uvA - 0.5) * (1.0 - k), 0.0, 1.0));
            accB += texture(uTexB, clamp(0.5 + (uvB - 0.5) * (1.0 + k), 0.0, 1.0));
        }
        colA = accA * 0.2;
        colB = accB * 0.2;
    } else if (uMode == 7) {
        // Retro pixelate mosaic transition peaking at p = 0.5.
        float mid = sin(p * 3.14159265);
        float cells = mix(320.0, 18.0, mid * mid);
        vec2 puv = (floor(uv * cells) + 0.5) / cells;
        colA = texture(uTexA, mix(uv, puv, step(0.01, mid)));
        colB = texture(uTexB, mix(uv, puv, step(0.01, mid)));
    } else if (uMode == 8) {
        // Swirl vortex twist transition peaking at p = 0.5.
        float mid = sin(p * 3.14159265);
        vec2 c = uv - 0.5;
        float r = length(c);
        float twist = mid * (1.0 - smoothstep(0.0, 0.85, r)) * TAU * 0.55;
        vec2 uvA = clamp(0.5 + rot(twist) * c, 0.0, 1.0);
        vec2 uvB = clamp(0.5 + rot(-twist) * c, 0.0, 1.0);
        colA = texture(uTexA, uvA);
        colB = texture(uTexB, uvB);
    } else {
        colA = texture(uTexA, uv);
        colB = texture(uTexB, uv);
    }

    if (uMode == 1) {
        // Multi-scale smooth noise dissolve.
        float n = valueNoise(uv * 10.0) * 0.65 + valueNoise(uv * 28.0) * 0.35;
        float edge = 0.10;
        t = smoothstep(n - edge, n + edge, p * (1.0 + 2.0 * edge) - edge);
    } else if (uMode == 2) {
        // Radial iris wipe expanding from the center.
        float dist = length(uv - vec2(0.5)) / 0.70710678;
        float edge = 0.12;
        t = smoothstep(dist - edge, dist + edge, p * (1.0 + 2.0 * edge) - edge);
    } else if (uMode == 3) {
        // Soft left-to-right wipe.
        float edge = 0.12;
        t = smoothstep(uv.x - edge, uv.x + edge, p * (1.0 + 2.0 * edge) - edge);
    } else if (uMode == 4) {
        // Soft top-to-bottom wipe (top-left origin after Y-flip).
        float edge = 0.12;
        t = smoothstep(uv.y - edge, uv.y + edge, p * (1.0 + 2.0 * edge) - edge);
    } else if (uMode == 5) {
        // Soft diagonal wipe from top-left to bottom-right.
        float diag = (uv.x + uv.y) * 0.5;
        float edge = 0.12;
        t = smoothstep(diag - edge, diag + edge, p * (1.0 + 2.0 * edge) - edge);
    } else if (uMode == 9) {
        // Horizontal Venetian blinds wipe (8 slats).
        float slat = fract(uv.y * 8.0);
        float edge = 0.08;
        t = smoothstep(slat - edge, slat + edge, p * (1.0 + 2.0 * edge) - edge);
    } else if (uMode == 10) {
        // Clockwise radial sweep starting from 12 o'clock (top-center; uv.y=1 is top in output).
        vec2 d = uv - vec2(0.5);
        float angle = (dot(d, d) > 0.0) ? fract(atan(d.x, d.y) / TAU + 1.0) : 0.0;
        float spokes = max(1.0, float(uCount));
        float sector = fract(angle * spokes);
        float edge = min(0.02 * spokes, 0.15);
        t = smoothstep(sector - edge, sector + edge, p * (1.0 + 2.0 * edge) - edge);
    }

    vec4 col = mix(colA, colB, t);
    if (uVignette > 0.0) {
        vec2 c = (uv - 0.5) * 2.0;
        float vig = 1.0 - smoothstep(0.35, 1.85, dot(c, c)) * clamp(uVignette, 0.0, 1.0);
        col.rgb *= vig;
    }
    FragColor = col;
}
