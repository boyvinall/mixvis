#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Cell density scale
uniform float uParam2; // Border glow sharpness
uniform float uParam3; // Edge palette shift

vec2 hash22(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453123);
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float scale = 3.2 + 2.6 * uParam1 + 0.12 * uBass;
    vec2 gv = p * scale;
    gv.y += uTime * 0.35;

    vec2 ip = floor(gv);
    vec2 fp = fract(gv);

    float minDist = 8.0;
    float secondDist = 8.0;
    vec2 bestCell = vec2(0.0);

    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 off = vec2(float(x), float(y));
            vec2 h = hash22(ip + off);
            vec2 pt = off + 0.5 + 0.42 * sin(uTime * (0.7 + 0.4 * h) + 6.2831 * h);
            float d = length(pt - fp);
            if (d < minDist) {
                secondDist = minDist;
                minDist = d;
                bestCell = h;
            } else if (d < secondDist) {
                secondDist = d;
            }
        }
    }

    float edge = secondDist - minDist;
    float border = exp(-edge * max(1.5, mix(3.0, 32.0, uParam2) - 1.5 * uHigh));
    float centerGlow = exp(-minDist * 4.5) * (0.35 + 0.15 * uBeat);

    vec3 baseA = mix(vec3(0.04, 0.14, 0.34), vec3(0.28, 0.06, 0.24), uParam3);
    vec3 baseB = mix(vec3(0.12, 0.28, 0.52), vec3(0.45, 0.14, 0.10), uParam3);
    vec3 cellCol = mix(baseA, baseB, bestCell.x) * (0.35 + 0.65 * (1.0 - minDist));

    vec3 edgeCool = vec3(0.10, 0.95, 1.00);
    vec3 edgeMid  = vec3(0.85, 0.25, 0.95);
    vec3 edgeWarm = vec3(1.00, 0.50, 0.12);
    float palT = clamp(uParam3 + (bestCell.y - 0.5) * 0.28 + (uMid - 0.5) * 0.12, 0.0, 1.0);
    vec3 edgeCol = palT < 0.5
        ? mix(edgeCool, edgeMid, palT * 2.0)
        : mix(edgeMid, edgeWarm, (palT - 0.5) * 2.0);
    vec3 col = cellCol + edgeCol * border * (0.85 + 0.25 * uBeat) + mix(vec3(0.45, 0.85, 1.0), vec3(1.0, 0.65, 0.35), uParam3) * centerGlow * 0.45;

    // Vignette.
    col *= clamp(1.15 - 0.35 * dot(p, p), 0.15, 1.0);
    FragColor = vec4(col, 1.0);
}
