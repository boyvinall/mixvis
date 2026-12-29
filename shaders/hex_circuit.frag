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

    float scale = 5.0 + 4.5 * uParam1 + 0.8 * uBass;
    vec2 uv = p * scale + vec2(uTime * 0.25, uTime * 0.12);
    vec4 hx = hexGrid(uv);

    float edge = hx.x;
    vec2 id = hx.yz;
    float rnd = hash21(floor(id * 2.0 + 0.5));

    // Radial beat ripple propagating across the PCB lattice.
    float distCenter = length(p);
    float waveSpeed = 1.8 + 2.2 * uParam2;
    float ripple = sin(distCenter * 8.0 - uTime * waveSpeed + rnd * 1.8);
    float pulse = smoothstep(0.35, 1.0, ripple) * (0.45 + 0.65 * uBeat);

    // Crisp hex border + glowing circuit nodes.
    float line = exp(-edge * (26.0 - 8.0 * uHigh));
    float innerTrace = exp(-abs(edge - 0.12) * 34.0) * step(0.55, rnd);
    float node = exp(-hx.w * 8.0) * (0.2 + 0.8 * fract(rnd * 7.3 + uTime * 0.45));

    vec3 baseCol = vec3(0.015, 0.02, 0.055);
    vec3 c1 = mix(vec3(0.08, 0.88, 1.0), vec3(1.0, 0.42, 0.12), uParam3);
    vec3 c2 = mix(vec3(0.88, 0.18, 0.82), vec3(0.18, 1.0, 0.65), uParam3);
    vec3 accent = mix(c1, c2, rnd);

    vec3 col = baseCol;
    col += accent * line * (0.28 + 0.92 * pulse + 0.35 * uMid);
    col += c1 * innerTrace * (0.35 + 0.55 * uHigh);
    col += mix(c2, vec3(1.0), 0.35) * node * (0.35 + 0.65 * uBeat);

    col = col / (1.0 + col * 0.42);
    col *= clamp(1.18 - 0.30 * dot(p, p), 0.18, 1.0);
    FragColor = vec4(col, 1.0);
}
