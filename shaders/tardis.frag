#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Box scale / tumble angle offset
uniform float uParam2; // Vortex turbulence & glow intensity
uniform float uParam3; // Vortex palette (classic blue/violet <-> golden/cyan)

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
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
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = m * p * 2.05;
        a *= 0.5;
    }
    return v;
}

float sdBox(vec3 p, vec3 b) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float sdCylinder(vec3 p, float r, float h) {
    vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
    return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

// Material IDs:
// 1 = TARDIS blue wood
// 2 = Glowing window panes
// 3 = POLICE BOX header sign
// 4 = Top beacon lamp
vec2 mapTardis(vec3 p) {
    // Rotate the box smoothly as it tumbles through the Time Vortex.
    // Keep uTime multiplied by constants so uParam1 drift never jitters at large uTime.
    p.xz *= rot(uTime * 0.72 + uParam1 * 0.8);
    p.xy *= rot(sin(uTime * 0.48) * 0.24);
    p.yz *= rot(0.18 + cos(uTime * 0.37) * 0.16);

    // Base plinth.
    float dBase = sdBox(p - vec3(0.0, -0.96, 0.0), vec3(0.57, 0.06, 0.57)) - 0.015;

    // Main cabinet body.
    float dBody = sdBox(p - vec3(0.0, -0.06, 0.0), vec3(0.49, 0.84, 0.49)) - 0.012;

    // 4 stout corner posts sticking slightly proud of the body.
    vec3 cp = vec3(abs(p.x) - 0.47, p.y + 0.06, abs(p.z) - 0.47);
    float dPosts = sdBox(cp, vec3(0.068, 0.86, 0.068)) - 0.01;

    // Overhanging crown / Police Box sign frieze.
    float dSignBand = sdBox(p - vec3(0.0, 0.76, 0.0), vec3(0.555, 0.095, 0.555)) - 0.01;
    float dCrownTop = sdBox(p - vec3(0.0, 0.88, 0.0), vec3(0.525, 0.045, 0.525)) - 0.01;

    // Stepped pyramid roof.
    float dRoof1 = sdBox(p - vec3(0.0, 0.955, 0.0), vec3(0.43, 0.045, 0.43)) - 0.012;
    float dRoof2 = sdBox(p - vec3(0.0, 1.025, 0.0), vec3(0.28, 0.038, 0.28)) - 0.012;

    // Roof lamp pedestal & glowing glass cylinder.
    float dLampBase = sdCylinder(p - vec3(0.0, 1.09, 0.0), 0.085, 0.03);
    float dLampGlass = sdCylinder(p - vec3(0.0, 1.18, 0.0), 0.068, 0.075);
    float dLampCap = sdCylinder(p - vec3(0.0, 1.27, 0.0), 0.088, 0.022);

    float dBlue = min(min(dBase, dBody), min(dPosts, min(dCrownTop, min(dRoof1, min(dRoof2, min(dLampBase, dLampCap))))));

    vec2 res = vec2(dBlue, 1.0);
    if (dSignBand < res.x) {
        res = vec2(dSignBand, 3.0);
    }
    if (dLampGlass < res.x) {
        res = vec2(dLampGlass, 4.0);
    }
    return res;
}

vec3 calcNormal(vec3 p) {
    float e = 0.0022;
    vec2 h = vec2(e, -e);
    return normalize(
        h.xyy * mapTardis(p + h.xyy).x +
        h.yyx * mapTardis(p + h.yyx).x +
        h.yxy * mapTardis(p + h.yxy).x +
        h.xxx * mapTardis(p + h.xxx).x
    );
}

// Compute local box coordinates matching mapTardis() for crisp procedural panel/window shading.
vec3 toLocalBox(vec3 p) {
    p.xz *= rot(uTime * 0.72 + uParam1 * 0.8);
    p.xy *= rot(sin(uTime * 0.48) * 0.24);
    p.yz *= rot(0.18 + cos(uTime * 0.37) * 0.16);
    return p;
}

// Swirling Doctor Who Time Vortex background.
vec3 renderVortex(vec2 uv) {
    vec2 q = uv;
    // Gently curving vortex center so the tunnel snakes through space.
    q -= vec2(sin(uTime * 0.31) * 0.18, cos(uTime * 0.24) * 0.12);
    float r = max(length(q), 0.04);
    float ang = atan(q.y, q.x);

    float turb = mix(0.65, 1.35, uParam2);
    float swirl = ang + 1.25 / (r + 0.35) + sin(r * 3.0 - uTime * 0.85) * 0.25;
    float depth = 1.6 / (r + 0.18) + uTime * 1.45;

    // Seamless periodic coordinates eliminate the atan() wrap seam on the left edge.
    vec2 ringDir = vec2(cos(swirl), sin(swirl));
    float n1 = fbm(ringDir * 1.65 + vec2(0.0, depth * 0.42 + uTime * 0.18));
    float n2 = fbm(vec2(cos(swirl * 2.0), sin(swirl * 2.0)) * 1.35 - vec2(uTime * 0.14, depth * 0.65));
    float clouds = smoothstep(0.22, 0.85, n1 * 0.65 + n2 * 0.45) * turb;

    // Streaks rushing past the camera (integer multiplier keeps seam-free).
    float streaks = pow(0.5 + 0.5 * sin(swirl * 10.0 + n1 * 5.0), 8.0) * smoothstep(0.05, 0.55, r);

    vec3 classicDeep = vec3(0.02, 0.05, 0.18);
    vec3 classicMid  = vec3(0.08, 0.34, 0.92);
    vec3 classicHi   = vec3(0.52, 0.72, 1.00);
    vec3 classicAcc  = vec3(0.58, 0.22, 0.95);

    vec3 warmDeep = vec3(0.03, 0.05, 0.14);
    vec3 warmMid  = vec3(0.12, 0.58, 0.88);
    vec3 warmHi   = vec3(1.00, 0.72, 0.28);
    vec3 warmAcc  = vec3(0.95, 0.32, 0.22);

    vec3 deepCol = mix(classicDeep, warmDeep, uParam3);
    vec3 midCol  = mix(classicMid,  warmMid,  uParam3);
    vec3 hiCol   = mix(classicHi,   warmHi,   uParam3);
    vec3 accCol  = mix(classicAcc,  warmAcc,  uParam3);

    vec3 col = mix(deepCol, midCol, clamp(clouds * 0.95, 0.0, 1.0));
    col = mix(col, accCol, clamp(n2 * n2 * 1.15, 0.0, 1.0) * 0.65);
    col += hiCol * streaks * (0.28 + 0.42 * uMid + 0.35 * uBeat);

    // Glowing vortex throat / horizon flash behind the TARDIS.
    float core = exp(-r * 3.2) * (0.65 + 0.55 * uBass + 0.35 * uBeat);
    col += mix(vec3(0.65, 0.82, 1.0), vec3(1.0, 0.82, 0.55), uParam3) * core * 0.85;

    // Crisp tiny pinpoint stars flying through the tunnel edges (no rectangular cells).
    vec2 sp = q * 6.5;
    vec2 sid = floor(sp);
    vec2 sf = fract(sp) - 0.5;
    float sh = hash21(sid);
    float star = 0.0;
    if (sh > 0.84) {
        vec2 starOff = vec2(hash21(sid + 11.3), hash21(sid + 27.1)) - 0.5;
        float sd = length(sf - starOff * 0.6);
        float twinkle = 0.55 + 0.45 * sin(uTime * 3.2 + sh * 40.0);
        star = exp(-sd * 28.0) * smoothstep(0.14, 0.55, r) * twinkle * (0.65 + 0.55 * uHigh);
    }
    col += vec3(0.88, 0.95, 1.0) * star;

    return col;
}

void main() {
    vec2 uv = vUV * 2.0 - 1.0;
    uv.x *= uResolution.x / max(uResolution.y, 1.0);

    vec3 col = renderVortex(uv);

    // Camera orbits slightly with gentle bobbing so the box flies dynamically through the vortex.
    float camDist = mix(4.3, 3.3, clamp(uParam1, 0.0, 1.0));
    vec3 ro = vec3(sin(uTime * 0.27) * 0.28, sin(uTime * 0.42) * 0.16, camDist);
    vec3 rd = normalize(vec3(uv, -1.55));

    // Raymarch the TARDIS.
    float t = 0.0;
    float matID = 0.0;
    bool hit = false;
    for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        vec2 res = mapTardis(p);
        if (res.x < 0.002) {
            matID = res.y;
            hit = true;
            break;
        }
        if (t > 10.0) break;
        t += res.x * 0.88;
    }

    // Glowing halo around the top beacon lamp even for near-miss rays.
    vec3 lampWorld = vec3(0.0, 1.18, 0.0);
    // Approximate inverse transform for lamp beacon flare alignment.
    vec3 lp = lampWorld;
    lp.yz *= rot(-(0.18 + cos(uTime * 0.37) * 0.16));
    lp.xy *= rot(-sin(uTime * 0.48) * 0.24);
    lp.xz *= rot(-(uTime * 0.72 + uParam1 * 0.8));
    vec3 toLamp = lp - ro;
    float proj = max(dot(toLamp, rd), 0.0);
    float lampDist = length(ro + rd * proj - lp);
    float beaconPulse = 0.65 + 0.55 * (0.5 + 0.5 * sin(uTime * 4.2)) + 0.85 * uBeat;
    vec3 lampTint = mix(vec3(0.82, 0.94, 1.0), vec3(1.0, 0.86, 0.52), uParam3 * 0.45);
    float halo = exp(-lampDist * 7.5) * 0.42 * beaconPulse;

    if (hit) {
        vec3 p = ro + rd * t;
        vec3 n = calcNormal(p);
        vec3 localP = toLocalBox(p);

        vec3 keyLight = normalize(vec3(0.65, 0.75, 0.85));
        vec3 rimLight = normalize(vec3(-0.75, 0.25, -0.6));
        float diff = max(dot(n, keyLight), 0.0);
        float rim = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.6);
        vec3 halfV = normalize(keyLight - rd);
        float spec = pow(max(dot(n, halfV), 0.0), 26.0);

        // Classic TARDIS police-box blue.
        vec3 tardisBlue = vec3(0.015, 0.145, 0.36);
        vec3 surfCol = tardisBlue * (0.32 + 0.92 * diff);

        // Determine dominant face UV for crisp recessed panels, doors, and windows.
        vec3 absL = abs(localP);
        bool sideFace = max(absL.x, absL.z) > 0.46 && localP.y > -0.90 && localP.y < 0.70;
        vec2 faceUV = absL.x > absL.z ? vec2(localP.z, localP.y) : vec2(localP.x, localP.y);

        if (matID < 1.5) {
            if (sideFace) {
                // Center vertical door seam.
                float seam = smoothstep(0.016, 0.004, abs(faceUV.x));
                surfCol *= (1.0 - 0.55 * seam);

                // Recessed blue wooden panels (3 rows x 2 columns below windows).
                if (faceUV.y < 0.22 && faceUV.y > -0.82 && abs(faceUV.x) > 0.035 && abs(faceUV.x) < 0.38) {
                    vec2 panelCoord = vec2(abs(faceUV.x) - 0.05, faceUV.y + 0.80);
                    float py = fract(panelCoord.y / 0.34);
                    float pBorder = smoothstep(0.09, 0.16, py) * smoothstep(0.91, 0.84, py)
                                  * smoothstep(0.02, 0.05, panelCoord.x) * smoothstep(0.32, 0.29, panelCoord.x);
                    surfCol *= (0.76 + 0.26 * pBorder);
                }

                // Glowing 6-pane multi-window on upper half of each door!
                if (faceUV.y > 0.25 && faceUV.y < 0.62 && abs(faceUV.x) > 0.06 && abs(faceUV.x) < 0.37) {
                    vec2 wUV = vec2((abs(faceUV.x) - 0.06) / 0.31, (faceUV.y - 0.25) / 0.37);
                    // 3 vertical x 2 horizontal window mullions.
                    float gx = abs(fract(wUV.x * 3.0) - 0.5);
                    float gy = abs(fract(wUV.y * 2.0) - 0.5);
                    float pane = smoothstep(0.45, 0.37, gx) * smoothstep(0.45, 0.37, gy);
                    vec3 winGlow = mix(vec3(0.98, 0.94, 0.78), vec3(0.75, 0.93, 1.0), 0.35 + 0.25 * uHigh);
                    surfCol = mix(tardisBlue * 0.45, winGlow * (1.15 + 0.45 * uBeat), pane);
                }

                // White "St. John / pull to open" tiny badge on the front door.
                if (localP.z > 0.46 && faceUV.x > -0.34 && faceUV.x < -0.10 && faceUV.y > -0.12 && faceUV.y < 0.12) {
                    surfCol = mix(surfCol, vec3(0.92, 0.94, 0.98) * (0.45 + 0.55 * diff), 0.92);
                }
            }
            surfCol += vec3(0.55, 0.78, 1.0) * spec * (0.28 + 0.25 * uHigh);
            surfCol += mix(vec3(0.32, 0.65, 1.0), vec3(1.0, 0.72, 0.38), uParam3) * rim * (0.65 + 0.50 * uBass);
        } else if (matID < 3.5) {
            // Black header band with glowing white "POLICE BOX" lettering strip illusion.
            vec2 sUV = absL.x > absL.z ? vec2(localP.z, localP.y) : vec2(localP.x, localP.y);
            float inSign = step(abs(sUV.y - 0.76), 0.055) * step(abs(sUV.x), 0.44);
            float txt = inSign * step(0.35, fract(sUV.x * 13.0)) * step(abs(sUV.y - 0.76), 0.026);
            vec3 signBg = vec3(0.015, 0.02, 0.045);
            vec3 signTxt = vec3(0.95, 0.97, 1.0) * (1.05 + 0.35 * uBeat);
            surfCol = mix(signBg, signTxt, txt * (0.82 + 0.18 * hash21(floor(vec2(sUV.x * 13.0, 2.0)))));
            surfCol += vec3(0.45, 0.72, 1.0) * rim * 0.35;
        } else {
            // Blazing pulsing top beacon lamp.
            surfCol = lampTint * (1.35 + 1.15 * beaconPulse);
        }

        // Subtle vortex reflection / dematerialization shimmer.
        float matShimmer = 0.06 * sin(localP.y * 14.0 - uTime * 3.5) * uMid;
        surfCol += mix(vec3(0.35, 0.68, 1.0), vec3(1.0, 0.75, 0.35), uParam3) * max(matShimmer, 0.0);

        col = surfCol;
    }

    // Add lamp beacon flare on top (occluded naturally only faintly so it beams brightly).
    col += lampTint * halo * (hit ? 0.55 : 1.0);

    // Subtle tone-mapping & gentle vignette.
    col = col / (1.0 + col * 0.38);
    col *= clamp(1.16 - 0.24 * dot(uv, uv), 0.20, 1.0);
    FragColor = vec4(col, 1.0);
}
