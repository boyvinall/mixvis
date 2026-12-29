#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Event horizon radius
uniform float uParam2; // Disk swirl speed
uniform float uParam3; // Disk color temperature (amber <-> violet/cyan)

const float TAU = 6.28318530718;

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p *= 2.07;
        a *= 0.5;
    }
    return v;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float r = max(length(p), 0.001);
    float horizonR = mix(0.20, 0.31, uParam1) + 0.015 * uBass;

    // Gravitational lensing bends background starfield UV outward near the event horizon.
    float bend = horizonR * horizonR / max(r, horizonR * 0.65);
    vec2 starUV = p * (1.0 - bend * 0.55) * 32.0 + vec2(uTime * 0.15, -uTime * 0.08);
    vec2 sCell = floor(starUV);
    vec2 sLocal = fract(starUV) - 0.5;
    float starRnd = hash21(sCell);
    float star = 0.0;
    if (starRnd > 0.92) {
        star = smoothstep(0.18, 0.0, length(sLocal)) * (0.45 + 0.55 * sin(uTime * 2.0 + starRnd * TAU));
    }

    vec3 col = vec3(0.01, 0.01, 0.025) + vec3(0.75, 0.85, 1.0) * star * (0.55 + 0.45 * uHigh);

    // Accretion disk palette.
    vec3 warmInner = vec3(1.0, 0.90, 0.68);
    vec3 warmOuter = vec3(0.95, 0.36, 0.12);
    vec3 coolInner = vec3(0.75, 0.95, 1.0);
    vec3 coolOuter = vec3(0.45, 0.22, 0.92);
    vec3 innerCol = mix(warmInner, coolInner, uParam3);
    vec3 outerCol = mix(warmOuter, coolOuter, uParam3);

    float swirlSpeed = mix(0.35, 1.15, uParam2);

    // Tilted equatorial accretion disk band (rotated unit vector avoids atan seam at -X).
    vec2 dp = vec2(p.x, p.y * 3.8);
    float dr = length(dp);
    float diskBand = exp(-pow((dr - (horizonR + 0.34)) * 3.2, 2.0));
    float da = -uTime * swirlSpeed + dr * 3.2;
    mat2 diskRot = mat2(cos(da), -sin(da), sin(da), cos(da));
    vec2 diskDir = diskRot * (dp / max(dr, 0.001));
    float dNoise = fbm(diskDir * (2.6 + dr * 2.0));
    float doppler = 0.72 + 0.38 * (-p.x / max(dr, 0.1));
    vec3 diskCol = mix(outerCol, innerCol, clamp(dNoise * 1.25, 0.0, 1.0)) * diskBand * dNoise * doppler;

    // Lensed upper & lower photon-ring arcs wrapping behind the black hole.
    float haloArc = exp(-abs(r - (horizonR + 0.075)) * 18.0);
    float ha = uTime * swirlSpeed * 0.7;
    mat2 haloRot = mat2(cos(ha), -sin(ha), sin(ha), cos(ha));
    vec2 haloDir = haloRot * (p / r);
    float haloNoise = fbm(haloDir * 2.8 + vec2(r * 2.5));
    vec3 haloCol = mix(outerCol, innerCol, haloArc) * haloArc * (0.55 + 0.65 * haloNoise);

    // Crisp photon ring right around the event horizon shadow.
    float photon = exp(-abs(r - horizonR) * 55.0) * (0.75 + 0.45 * uBeat);

    col += diskCol * (1.2 + 0.45 * uMid);
    col += haloCol * (0.95 + 0.35 * uBass);
    col += innerCol * photon;

    // Pure dark event horizon core in front of back half of disk.
    float shadow = smoothstep(horizonR - 0.015, horizonR + 0.025, r);
    // Keep front equatorial strip glowing across the bottom edge of the shadow.
    float frontBand = smoothstep(0.06, -0.02, p.y) * smoothstep(-0.18, -0.04, p.y) * diskBand * smoothstep(horizonR * 1.4, horizonR * 0.2, abs(p.x));
    col = col * shadow + diskCol * frontBand * 0.85;

    col = col / (1.0 + col * 0.45);
    FragColor = vec4(col, 1.0);
}
