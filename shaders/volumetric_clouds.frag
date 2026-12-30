#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Cloud billow scale
uniform float uParam2; // Drift speed multiplier
uniform float uParam3; // Palette (sunset amber <-> violet <-> arctic cyan)

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
    );
}

float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p = m * p * 2.03 + vec2(2.3, 5.1);
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Rich 3-stop atmospheric palette.
    vec3 skyTop = uParam3 < 0.5
        ? mix(vec3(0.06, 0.08, 0.24), vec3(0.08, 0.03, 0.18), uParam3 * 2.0)
        : mix(vec3(0.08, 0.03, 0.18), vec3(0.02, 0.07, 0.18), (uParam3 - 0.5) * 2.0);
    vec3 skyHor = uParam3 < 0.5
        ? mix(vec3(0.62, 0.24, 0.18), vec3(0.45, 0.12, 0.42), uParam3 * 2.0)
        : mix(vec3(0.45, 0.12, 0.42), vec3(0.06, 0.42, 0.55), (uParam3 - 0.5) * 2.0);
    vec3 litCol = uParam3 < 0.5
        ? mix(vec3(1.00, 0.72, 0.36), vec3(1.00, 0.45, 0.82), uParam3 * 2.0)
        : mix(vec3(1.00, 0.45, 0.82), vec3(0.42, 0.96, 1.00), (uParam3 - 0.5) * 2.0);
    vec3 shdCol = uParam3 < 0.5
        ? mix(vec3(0.18, 0.10, 0.22), vec3(0.16, 0.06, 0.26), uParam3 * 2.0)
        : mix(vec3(0.16, 0.06, 0.26), vec3(0.04, 0.14, 0.28), (uParam3 - 0.5) * 2.0);

    // Sky gradient + radiant off-center sun/moon source.
    float skyT = smoothstep(-0.85, 0.95, p.y);
    vec3 sky = mix(skyHor, skyTop, pow(skyT, 0.75));
    vec2 sunPos = vec2(0.28, 0.22);
    vec2 toSun = normalize(sunPos - p + vec2(0.0001));
    float sunDist = length(p - sunPos);
    sky += litCol * exp(-sunDist * 3.4) * (0.65 + 0.20 * uBass);
    sky += mix(litCol, vec3(1.0, 0.98, 0.92), 0.75) * smoothstep(0.20, 0.06, sunDist) * 0.95;

    float scale = mix(1.0, 3.6, uParam1);
    // Keep uTime multiplier constant so uParam2 drift never whip-pans at large uTime.
    float speed = 0.22;
    float forwardScatter = pow(max(0.0, 1.0 - sunDist * 0.55), 3.0);

    // Front-to-back volumetric cloud compositing with directional self-shadowing.
    vec3 acc = vec3(0.0);
    float trans = 1.0;

    for (int i = 0; i < 4; i++) {
        float fi = float(i);
        float layerScale = scale * (0.72 + 0.36 * fi);
        vec2 drift = vec2(uTime * speed * (0.65 + 0.32 * fi), -uTime * speed * 0.14 * (fi + 1.0));
        vec2 uv = p * layerScale + drift + vec2(fi * 4.3, fi * 2.7);

        // Gentle organic domain warp so clouds billow instead of looking like flat noise.
        vec2 warp = vec2(fbm(uv * 0.65 + 1.7), fbm(uv * 0.65 + vec2(5.2, 2.9)));
        float baseN = fbm(uv + (warp - 0.5) * 0.85);
        float density = smoothstep(0.36, 0.78, baseN);

        if (density > 0.001) {
            // Directional light sample toward the sun for Beer-Lambert self-shadowing.
            float lightN = fbm(uv + (warp - 0.5) * 0.85 + toSun * 0.22);
            float shadow = exp(-max(0.0, lightN - 0.28) * 3.8);
            float silverLining = smoothstep(0.0, 0.55, density) * (1.0 - smoothstep(0.45, 0.95, density));

            vec3 cloudCol = mix(shdCol, litCol, clamp(shadow * 0.85 + 0.18 + 0.25 * forwardScatter, 0.0, 1.0));
            cloudCol += mix(litCol, vec3(1.0, 0.97, 0.92), 0.65) * silverLining * (0.35 + 0.65 * forwardScatter) * (0.75 + 0.25 * uHigh);
            cloudCol *= 0.92 + 0.16 * uMid + 0.12 * uBeat;

            float alpha = density * (0.62 - 0.08 * fi);
            acc += cloudCol * alpha * trans;
            trans *= (1.0 - alpha);
            if (trans < 0.04) break;
        }
    }

    vec3 col = acc + sky * trans;
    col = col / (1.0 + col * 0.30);
    col *= clamp(1.16 - 0.22 * dot(p, p), 0.25, 1.0);
    FragColor = vec4(col, 1.0);
}
