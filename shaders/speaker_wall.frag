#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Stack grid density / zoom
uniform float uParam2; // Bass cone excursion & cabinet shake intensity
uniform float uParam3; // LED VU & UV rim palette (amber/red/green <-> acid cyan/magenta/lime)

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// Render one ribbed bass-bin speaker cabinet inside local cell coordinates [-0.5, 0.5].
vec3 renderCabinet(vec2 cp, vec2 cellID, float excursion, float shift) {
    float cabHash = hash21(cellID * 1.73 + 0.5);
    float beatPhase = 0.72 + 0.28 * sin(uTime * 1.6 + cabHash * 6.283);

    // Subtle per-cabinet kick pulse.
    float pump = excursion * (0.45 * uBass + 0.55 * uBeat) * beatPhase;

    // Wooden outer cabinet bevel & recessed baffle frame.
    vec2 boxEdge = abs(cp);
    float frame = max(boxEdge.x, boxEdge.y);
    float outerBorder = smoothstep(0.455, 0.485, frame);
    float innerRecess = smoothstep(0.415, 0.445, frame);

    // Subtle diagonal brushed wood/tolex texture.
    float tolex = (hash21(floor(cp * 180.0) + cellID * 17.0) - 0.5) * 0.04;
    vec3 cabCol = vec3(0.065, 0.062, 0.075) + tolex;

    // Corner metal brackets.
    vec2 cornerD = abs(cp) - vec2(0.425);
    float bracket = step(0.0, cornerD.x) * step(0.0, cornerD.y) * step(frame, 0.475);
    cabCol = mix(cabCol, vec3(0.18, 0.19, 0.22), bracket * 0.85);

    // Four mounting bolts around the woofer.
    vec2 boltP = abs(cp) - vec2(0.305);
    float bolt = smoothstep(0.022, 0.014, length(boltP));
    cabCol = mix(cabCol, vec3(0.28, 0.30, 0.34), bolt * 0.9);

    // Ribbed woofer cone geometry.
    float r = length(cp);
    float maxR = 0.36 + 0.028 * pump;
    float coneMask = 1.0 - smoothstep(maxR - 0.008, maxR + 0.008, r);

    // Center dust cap punches outward noticeably on kick hits.
    float capR = 0.115 + 0.024 * pump;
    float capMask = 1.0 - smoothstep(capR - 0.006, capR + 0.006, r);

    // Rubber surround roll near outer edge of cone.
    float surround = exp(-pow((r - (maxR - 0.028)) / 0.024, 2.0));

    // Ribbed paper cone grooves.
    float ribs = 0.5 + 0.5 * sin(r * 145.0 - pump * 8.0);
    float coneShade = mix(0.05, 0.16, smoothstep(0.05, maxR, r)) * (0.78 + 0.22 * ribs);
    // Directional warehouse overhead specular.
    vec2 dir = r > 1e-4 ? cp / r : vec2(0.0, 1.0);
    float topLight = clamp(dot(dir, normalize(vec2(-0.35, 0.94))) * 0.5 + 0.5, 0.0, 1.0);
    vec3 wooferCol = vec3(coneShade) * (0.65 + 0.75 * topLight);
    wooferCol += vec3(0.11, 0.11, 0.13) * surround * (0.55 + 0.85 * topLight);

    // Glossy dome dust cap with crisp highlight.
    float capDome = sqrt(max(1.0 - pow(r / max(capR, 1e-4), 2.0), 0.0));
    float capSpec = exp(-length((cp / max(capR, 1e-4)) - vec2(-0.28, 0.34)) * 3.8);
    vec3 capCol = vec3(0.05 + 0.11 * capDome) + vec3(0.55, 0.58, 0.65) * capSpec * (0.45 + 0.55 * uBeat);

    wooferCol = mix(wooferCol, capCol, capMask);

    // UV rim glow around the woofer surround and baffle slot.
    vec3 rimColA = mix(vec3(1.00, 0.36, 0.06), vec3(0.06, 0.95, 1.00), shift);
    vec3 rimColB = mix(vec3(1.00, 0.08, 0.22), vec3(0.95, 0.12, 0.85), shift);
    vec3 rimCol = mix(rimColA, rimColB, cabHash);

    float ringGlow = exp(-abs(r - maxR) * 34.0) * (0.35 + 1.05 * uBass + 0.6 * uBeat);
    float slotGlow = exp(-abs(r - capR) * 48.0) * (0.25 + 0.85 * uHigh);
    wooferCol += rimCol * (ringGlow * 0.72 + slotGlow * 0.42);

    vec3 col = mix(cabCol, wooferCol, coneMask);

    // Darken inner cabinet seam and outer bezel separation.
    col *= 1.0 - innerRecess * 0.42;
    col = mix(col, vec3(0.015, 0.012, 0.02), outerBorder);

    // Bass-port LED strip VU meter along the vertical side edges of each cabinet.
    float stripX = abs(abs(cp.x) - 0.398);
    if (stripX < 0.014 && abs(cp.y) < 0.34) {
        float ledY = (cp.y + 0.34) / 0.68;
        float level = clamp(0.18 + 0.55 * uMid + 0.38 * uBass + 0.25 * sin(uTime * 4.5 + cellID.x * 2.1 + cellID.y), 0.0, 1.0);
        float seg = step(0.22, fract(ledY * 14.0));
        float lit = step(ledY, level) * seg;
        vec3 vuCol = mix(
            mix(vec3(0.15, 1.0, 0.25), vec3(1.0, 0.82, 0.05), smoothstep(0.35, 0.72, ledY)),
            vec3(1.0, 0.12, 0.16),
            smoothstep(0.72, 0.96, ledY)
        );
        vec3 vuUV = mix(
            mix(vec3(0.45, 1.0, 0.15), vec3(0.05, 0.92, 1.0), smoothstep(0.35, 0.72, ledY)),
            vec3(1.0, 0.10, 0.82),
            smoothstep(0.72, 0.96, ledY)
        );
        col += mix(vuCol, vuUV, shift) * lit * (0.7 + 0.65 * uHigh);
    }

    // Subtle protective mesh sheen over the corner areas.
    vec2 mesh = fract(cp * 44.0) - 0.5;
    float meshDot = smoothstep(0.22, 0.12, length(mesh));
    col += rimCol * meshDot * (1.0 - coneMask) * 0.035 * (0.3 + uHigh);

    return col;
}

void main() {
    vec2 uv = vUV;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = uv - 0.5;
    p.x *= aspect;

    float shift = uParam3;
    float excursion = mix(0.25, 1.35, uParam2);

    // Subtle camera punch/shake on heavy bass hits.
    float shakeAmt = 0.008 * uBeat * excursion;
    vec2 shake = vec2(
        sin(uTime * 57.0) * shakeAmt,
        cos(uTime * 63.0) * shakeAmt
    );
    p += shake;

    // Slight slow zoom/pan across the towering wall of bass bins.
    float scale = mix(1.45, 3.6, uParam1);
    vec2 gridP = p * scale + vec2(sin(uTime * 0.22) * 0.35, uTime * 0.14);

    vec2 cellID = floor(gridP);
    vec2 cp = fract(gridP) - 0.5;

    // Faint chromatic bass thump split.
    float ca = 0.004 * uBeat * excursion;
    vec3 col;
    col.r = renderCabinet(cp + vec2(ca, 0.0), cellID, excursion, shift).r;
    col.g = renderCabinet(cp, cellID, excursion, shift).g;
    col.b = renderCabinet(cp - vec2(ca, 0.0), cellID, excursion, shift).b;

    // Diagonal UV wash sweeping across the entire sound system stack.
    float sweep = sin(p.x * 2.1 + p.y * 1.4 - uTime * 0.85) * 0.5 + 0.5;
    vec3 washCol = mix(
        mix(vec3(1.0, 0.42, 0.08), vec3(0.15, 0.9, 1.0), shift),
        mix(vec3(0.95, 0.10, 0.35), vec3(0.95, 0.10, 0.85), shift),
        sweep
    );
    col += washCol * pow(sweep, 3.0) * (0.06 + 0.12 * uMid);

    // Warm up overall dynamic range so cabinets look punchy on dark club screens.
    col = pow(max(col, vec3(0.0)), vec3(0.92));
    col = clamp(col, 0.0, 1.0);
    FragColor = vec4(col, 1.0);
}
