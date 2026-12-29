#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Hex grid scale
uniform float uParam2; // Pulse ripple speed
uniform float uParam3; // Accent color balance (cyan <-> amber/magenta)

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
}

// Returns distance to hex edge (x) and hex cell id (yz).
vec4 hexGrid(vec2 p) {
    vec2 r = vec2(1.0, 1.7320508);
    vec2 h = r * 0.5;
    vec2 a = mod(p, r) - h;
    vec2 b = mod(p - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b;
    vec2 id = p - gv;
    vec2 ap = abs(gv);
    float edge = 0.5 - max(dot(ap, normalize(r)), ap.x);
    return vec4(edge, id.x, id.y, length(gv));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    float scale = 5.0 + 4.5 * uParam1 + 0.06 * uBass;
    vec2 uv = p * scale + vec2(uTime * 0.18, uTime * 0.09);
    vec4 hx = hexGrid(uv);

    float edge = hx.x;
    float edgeAA = max(fwidth(edge), 0.002);
    vec2 id = hx.yz;
    float rnd = hash21(floor(id * 2.0 + 0.5));

    // Radial beat ripple propagating across the PCB lattice.
    float distCenter = length(p);
    float waveSpeed = 1.4 + 1.6 * uParam2;
    float ripple = sin(distCenter * 6.5 - uTime * waveSpeed + rnd * 1.8);
    float pulse = smoothstep(0.25, 1.0, ripple) * (0.45 + 0.45 * uBeat);

    // Anti-aliased hex border + glowing circuit nodes.
    float lineWidth = 0.025 + 0.01 * uMid;
    float line = 1.0 - smoothstep(lineWidth - edgeAA, lineWidth + edgeAA * 2.5, edge);
    line = max(line, 0.35 * exp(-edge * 16.0));
    float innerDist = abs(edge - 0.12);
    float innerTrace = (1.0 - smoothstep(0.012 - edgeAA, 0.012 + edgeAA * 2.0, innerDist)) * step(0.55, rnd);
    float nodePulse = 0.5 + 0.5 * sin(rnd * 6.2831853 + uTime * 0.7);
    float node = exp(-hx.w * 7.0) * (0.25 + 0.75 * nodePulse);

    vec3 baseCol = vec3(0.015, 0.02, 0.055);
    vec3 c1 = mix(vec3(0.08, 0.88, 1.0), vec3(1.0, 0.42, 0.12), uParam3);
    vec3 c2 = mix(vec3(0.88, 0.18, 0.82), vec3(0.18, 1.0, 0.65), uParam3);
    vec3 accent = mix(c1, c2, rnd);

    vec3 col = baseCol;
    col += accent * line * (0.30 + 0.70 * pulse + 0.22 * uMid);
    col += c1 * innerTrace * (0.28 + 0.25 * uHigh);
    col += mix(c2, vec3(1.0), 0.30) * node * (0.35 + 0.45 * uBeat);

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.30 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
