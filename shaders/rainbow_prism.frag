#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1;   // Multi-axis rotation speed
uniform float     uParam2;   // Rainbow spectrum cycle speed
uniform float     uParam3;   // Shape morph (rounded cube <-> faceted octahedron)
uniform sampler2D uImage;    // Optional image texture (texture unit 3)
uniform float     uHasImage; // 1.0 when uImage is bound from YAML, 0.0 otherwise

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

// Smooth full-spectrum rainbow palette.
vec3 rainbow(float t) {
    return 0.52 + 0.48 * cos(TAU * (t + vec3(0.0, 0.333, 0.667)));
}

float sdRoundBox(vec3 p, vec3 b, float r) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float sdOctahedron(vec3 p, float s) {
    p = abs(p);
    return (p.x + p.y + p.z - s) * 0.57735027;
}

vec3 rotate3D(vec3 p, float spin) {
    p.xy *= rot(uTime * spin * 0.53);
    p.yz *= rot(uTime * spin * 0.79);
    p.xz *= rot(uTime * spin * 0.41);
    return p;
}

float mapShape(vec3 p) {
    float spin = mix(0.22, 0.72, uParam1);
    p = rotate3D(p, spin);

    float breathe = 1.0 + 0.07 * uBass;
    if (uHasImage > 0.5) {
        // Thin floating 3D plaque/card holding the user-supplied image on both faces.
        return sdRoundBox(p / breathe, vec3(0.76, 0.76, 0.045), 0.03) * breathe;
    }
    float dBox = sdRoundBox(p / breathe, vec3(0.56), 0.14) * breathe;
    float dOct = sdOctahedron(p / breathe, 0.98) * breathe;
    return mix(dBox, dOct, uParam3);
}

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(0.002, 0.0);
    return normalize(vec3(
        mapShape(p + e.xyy) - mapShape(p - e.xyy),
        mapShape(p + e.yxy) - mapShape(p - e.yxy),
        mapShape(p + e.yyx) - mapShape(p - e.yyx)
    ));
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    float spin = mix(0.22, 0.72, uParam1);
    float hueSpeed = mix(0.10, 0.45, uParam2);
    float baseHue = uTime * hueSpeed;

    // Soft ambient rainbow nebula backdrop.
    float r = length(uv);
    vec3 col = vec3(0.015, 0.014, 0.032);
    col += rainbow(baseHue + r * 0.35 + uv.x * 0.2) * exp(-r * 1.9) * (0.16 + 0.12 * uMid);

    vec3 ro = vec3(0.0, 0.0, -2.9);
    vec3 rd = normalize(vec3(uv, 1.45));

    float t = 0.0;
    float glow = 0.0;
    bool hit = false;
    vec3 p = ro;

    for (int i = 0; i < 64; i++) {
        p = ro + rd * t;
        float d = mapShape(p);
        glow += exp(-abs(d) * 14.0) * 0.032;
        if (d < 0.003) {
            hit = true;
            break;
        }
        t += d;
        if (t > 6.0) break;
    }

    if (hit) {
        vec3 n = calcNormal(p);
        vec3 viewDir = -rd;
        vec3 lightDir = normalize(vec3(0.55, 0.65, -0.75));
        float diff = max(dot(n, lightDir), 0.0);
        float spec = pow(max(dot(reflect(-lightDir, n), viewDir), 0.0), 36.0);
        float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 2.6);

        vec3 irid = rainbow(baseHue + dot(n, vec3(0.45, 0.35, 0.25)) * 0.85 + length(p.xy) * 0.35);
        vec3 edgeRainbow = rainbow(baseHue + 0.45 + fresnel * 0.5);

        if (uHasImage > 0.5) {
            float breathe = 1.0 + 0.07 * uBass;
            vec3 lp = rotate3D(p, spin) / breathe;
            vec2 imgUV = clamp(lp.xy / 1.52 + 0.5, 0.0, 1.0);
            vec3 texCol = texture(uImage, imgUV).rgb;
            vec3 tinted = texCol * mix(vec3(1.0), irid * 1.35, 0.62);
            col = tinted * (0.45 + 0.72 * diff)
                + edgeRainbow * fresnel * (0.65 + 0.45 * uBeat)
                + vec3(1.0, 0.98, 1.0) * spec * (0.45 + 0.40 * uHigh);
        } else {
            col = irid * (0.28 + 0.78 * diff)
                + edgeRainbow * fresnel * (0.85 + 0.55 * uBeat)
                + vec3(1.0, 0.98, 1.0) * spec * (0.65 + 0.55 * uHigh);
        }
    }

    // Soft prismatic aura halo hugging the rotating shape/image.
    col += rainbow(baseHue + r * 0.5 + 0.25) * glow * (0.55 + 0.45 * uBeat);

    col = col / (1.0 + col * 0.38);
    FragColor = vec4(col, 1.0);
}
