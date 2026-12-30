#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Horizon tilt angle & gentle roll
uniform float uParam2; // Ring density & travel speed
uniform float uParam3; // Rainbow spectrum phase offset

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

// Vivid, high-saturation rainbow spectrum matching neon light rings.
vec3 rainbow(float t) {
    vec3 col = 0.5 + 0.5 * cos(TAU * (t + vec3(0.0, 0.33, 0.67)));
    return pow(max(col, 0.0), vec3(0.85));
}

// Renders one perspective plane of glowing concentric rainbow rings.
vec3 renderPlane(vec2 rp, float planeSign, float hueShift, float ringFreq, float travel) {
    // Horizon gap: razor-clean pure black void between the two tilted planes.
    float gap = 0.075 - 0.012 * uBeat;
    float py = abs(rp.y) - gap;
    if (py <= 0.0) {
        return vec3(0.0);
    }

    // Perspective projection onto parallel planes at y = ±planeH.
    // Slightly higher planeH keeps the outer rings sweeping grandly across the frame
    // while pulling the bullseye center right up to the horizon edge.
    float planeH = 0.88 + 0.08 * uBass;
    float z = planeH / (py + 0.018);
    float x = rp.x * z;

    // Slight lateral offset between upper and lower discs for dynamic tension.
    float cx = -0.14 * planeSign + 0.18 * sin(uTime * 0.27 + planeSign * 1.1);
    float cz = 5.4 + 0.35 * sin(uTime * 0.21);

    // Subtle oblique stretch so the rings form sleek sweeping ellipses.
    vec2 local = vec2((x - cx) * 0.62, (z - cz) * 0.42);
    float d = length(local);

    // Use a slightly compressed radial coordinate so inner rings stay crisp and dense
    // near the vanishing point while outer arcs widen across the corners.
    float rCoord = pow(max(d, 0.0001), 0.72) * ringFreq - travel;

    // Screen-space derivative for clean anti-aliasing where rings compress near the horizon.
    float fw = fwidth(rCoord);
    float aaFade = 1.0 / (1.0 + fw * fw * 6.0);

    // Primary crisp neon rings with soft glowing halos.
    float ringWave = abs(fract(rCoord) - 0.5) * 2.0; // 0 at center of ring, 1 between
    float lineWidth = 0.085 + 0.025 * uBeat + 0.018 * uHigh;
    float core = exp(-pow(ringWave / max(lineWidth, 0.01), 2.0)) * aaFade;
    float halo = exp(-ringWave * (3.8 - 0.6 * uBass)) * mix(0.25, 1.0, aaFade);

    // Secondary finer harmonic arcs for rich layered depth.
    float subWave = abs(fract(rCoord * 2.0 + 0.25) - 0.5) * 2.0;
    float subLine = exp(-pow(subWave / 0.11, 2.0)) * (0.26 + 0.28 * uMid) * aaFade;

    // Cross-cut subtle perspective streak lines sweeping across the upper/lower arcs.
    float angle = atan(local.y, local.x);
    float sweepLine = exp(-abs(sin(angle - 0.52 * planeSign)) * 28.0) * 0.38 * aaFade;

    // Rich rainbow progression:
    // Upper plane sweeps lime green / yellow / orange outside -> crimson / magenta / violet / cyan inside.
    // Lower plane sweeps electric blue / cyan outside -> emerald / yellow / orange / pink inside.
    float hue = hueShift - d * 0.185 - uTime * 0.045;
    vec3 ringCol = rainbow(hue);

    // Outer ambient neon wash so the broad outer bands glow lushly like backlit glass,
    // fading cleanly to pure black near the horizon edge.
    float outerWash = smoothstep(0.55, 3.6, d) * (0.16 + 0.14 * halo + 0.12 * uBass);
    vec3 washCol = rainbow(hue + 0.04);

    // Combine core, halo, secondary harmonic rings, and subtle glossy wash.
    vec3 col = vec3(0.0);
    col += ringCol * core * (1.42 + 0.35 * uBeat + 0.25 * uHigh);
    col += ringCol * halo * (0.55 + 0.20 * uBass);
    col += rainbow(hue - 0.08) * subLine;
    col += washCol * outerWash;
    col += rainbow(hue + 0.12) * sweepLine * smoothstep(0.2, 1.5, d);

    // Crisp hot inner bullseye highlight near the vanishing point.
    col += ringCol * exp(-d * 3.8) * (0.28 + 0.45 * uBeat);

    // Smooth anti-aliased edge at the horizon gap: kills aliasing shimmer while keeping a clean neon rim.
    float edgeMask = smoothstep(0.0, 0.022, py);
    float farBand = smoothstep(0.0, 0.09, py);
    // Gentle desaturated average glow right at the extreme vanishing fringe.
    vec3 horizonGlow = rainbow(hueShift - 0.32 - uTime * 0.045) * 0.45 * (1.0 - aaFade);

    return (col * mix(0.45, 1.0, farBand) + horizonGlow * edgeMask) * edgeMask;
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Horizon tilt sweeping -180..+180 degrees across uParam1 with a gentle roll wobble.
    float baseTilt = mix(-0.5 * TAU, 0.5 * TAU, uParam1);
    float tilt = baseTilt + 0.055 * sin(uTime * 0.22);
    vec2 rp = rot(tilt) * p;

    float ringFreq = mix(2.2, 3.8, uParam2);
    // Keep uTime multiplier constant so uParam2 drift never causes rapid ring jitter at large uTime.
    float travel = uTime * 0.52;

    float paletteShift = uParam3;
    vec3 col;
    if (rp.y >= 0.0) {
        // Visually lower plane (before dissolve.frag Y-flip): electric blue/cyan sweeping inward to emerald/yellow/pink.
        col = renderPlane(rp, 1.0, 0.22 + paletteShift, ringFreq, travel);
    } else {
        // Visually upper plane (before dissolve.frag Y-flip): lime/yellow/orange sweeping inward to crimson/magenta/violet/cyan.
        col = renderPlane(rp, -1.0, 0.90 + paletteShift, ringFreq, travel);
    }

    // Soft tone mapping that keeps neon cores luminous and pure black gaps deep.
    col = col / (1.0 + col * 0.42);
    col = pow(max(col, 0.0), vec3(0.95));

    FragColor = vec4(col, 1.0);
}
