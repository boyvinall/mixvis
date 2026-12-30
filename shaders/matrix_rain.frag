#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Column density
uniform float uParam2; // Rain fall speed
uniform float uParam3; // Glyph tint (matrix green <-> cyan/magenta)

float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

// Crisp 5x7 Matrix/katakana-inspired bitmap glyphs (each uint packs 35 bits, row-major top-to-bottom).
float glyph(vec2 uv, float seed) {
    // Center glyph inside the cell with clean breathing room.
    vec2 p = (uv - vec2(0.14, 0.10)) / vec2(0.72, 0.80);
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) {
        return 0.0;
    }

    vec2 grid = p * vec2(5.0, 7.0);
    ivec2 cell = ivec2(floor(grid));
    vec2 f = fract(grid);
    // Flip Y so row 0 is the top of the character.
    int row = 6 - clamp(cell.y, 0, 6);
    int col = clamp(cell.x, 0, 4);

    // 16 distinct 5-bit rows packed into ints (MSB = left column).
    int idx = int(floor(fract(seed) * 16.0)) & 15;
    int r0 = 0, r1 = 0, r2 = 0, r3 = 0, r4 = 0, r5 = 0, r6 = 0;

    if (idx == 0)       { r0=31; r1=1;  r2=1;  r3=15; r4=1;  r5=1;  r6=31; } // ヨ
    else if (idx == 1)  { r0=31; r1=4;  r2=4;  r3=31; r4=4;  r5=4;  r6=31; } // エ / 三
    else if (idx == 2)  { r0=31; r1=1;  r2=1;  r3=1;  r4=1;  r5=1;  r6=31; } // コ
    else if (idx == 3)  { r0=31; r1=17; r2=17; r3=17; r4=17; r5=17; r6=31; } // ロ
    else if (idx == 4)  { r0=4;  r1=31; r2=4;  r3=31; r4=4;  r5=10; r6=17; } // ホ
    else if (idx == 5)  { r0=31; r1=4;  r2=4;  r3=4;  r4=4;  r5=8;  r6=16; } // テ
    else if (idx == 6)  { r0=17; r1=17; r2=17; r3=31; r4=17; r5=17; r6=17; } // H
    else if (idx == 7)  { r0=31; r1=16; r2=16; r3=31; r4=16; r5=16; r6=16; } // F
    else if (idx == 8)  { r0=10; r1=31; r2=10; r3=10; r4=31; r5=10; r6=10; } // サ
    else if (idx == 9)  { r0=14; r1=17; r2=1;  r3=6;  r4=8;  r5=16; r6=31; } // 2
    else if (idx == 10) { r0=14; r1=17; r2=1;  r3=14; r4=1;  r5=17; r6=14; } // 3
    else if (idx == 11) { r0=31; r1=1;  r2=2;  r3=4;  r4=8;  r5=8;  r6=8;  } // 7
    else if (idx == 12) { r0=14; r1=17; r2=17; r3=14; r4=17; r5=17; r6=14; } // 8
    else if (idx == 13) { r0=14; r1=17; r2=17; r3=15; r4=1;  r5=2;  r6=12; } // 9
    else if (idx == 14) { r0=16; r1=16; r2=30; r3=20; r4=20; r5=24; r6=16; } // ト / 卜
    else                { r0=17; r1=17; r2=10; r3=4;  r4=10; r5=17; r6=17; } // メ

    int bits = r0;
    if (row == 1) bits = r1;
    else if (row == 2) bits = r2;
    else if (row == 3) bits = r3;
    else if (row == 4) bits = r4;
    else if (row == 5) bits = r5;
    else if (row == 6) bits = r6;

    float on = float((bits >> (4 - col)) & 1);
    // Slightly rounded crisp LED dot/segment look inside each bitmap cell.
    vec2 d = abs(f - 0.5);
    float seg = smoothstep(0.50, 0.34, d.x) * smoothstep(0.50, 0.34, d.y);
    return on * seg;
}

void main() {
    // Keep grid column count fixed so uParam1 drift never rescales/jitters glyphs.
    float cols = 38.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 gridSize = vec2(cols, cols / aspect);

    vec2 gv = vUV * gridSize;
    vec2 id = floor(gv);
    vec2 f = fract(gv);

    float colSeed = hash21(vec2(id.x, 1.7));
    // Smoothly control visible column density with uParam1 without sliding the grid.
    float colDensity = smoothstep(0.0, 0.25, mix(0.35, 1.15, uParam1) - colSeed);
    // Keep fall speed constant w.r.t. uTime so uParam2 drift never causes jitter at large uTime.
    float speed = 5.5 * (0.55 + colSeed * 0.95);
    float dropPos = mod(id.y + uTime * speed + colSeed * 40.0, gridSize.y + 8.0);
    float trailLen = mix(6.0, 18.0, uParam2) + colSeed * 10.0 + 3.0 * uMid;
    float trail = clamp(1.0 - dropPos / trailLen, 0.0, 1.0);
    trail = pow(trail, 1.8) * colDensity;

    float head = smoothstep(1.2, 0.0, dropPos) * colDensity;
    float flickerSeed = hash21(id + floor(uTime * 5.0 + colSeed * 10.0));
    float ch = glyph(f, flickerSeed);

    vec3 greenCol = vec3(0.08, 0.95, 0.36);
    vec3 cyberCol = vec3(0.12, 0.82, 1.0);
    vec3 magCol   = vec3(0.95, 0.18, 0.78);
    vec3 baseTint = mix(greenCol, mix(cyberCol, magCol, max(0.0, uParam3 * 2.0 - 1.0)), min(1.0, uParam3 * 2.0));

    vec3 col = vec3(0.01, 0.02, 0.015);
    col += baseTint * ch * trail * (0.85 + 0.40 * uMid + 0.30 * uBass);
    col += mix(baseTint, vec3(0.95, 1.0, 0.98), 0.78) * ch * head * (1.2 + 0.55 * uBeat);

    // Subtle vertical phosphor glow behind bright rain heads.
    col += baseTint * head * 0.18 * (0.6 + 0.6 * uHigh);
    col = col / (1.0 + col * 0.35);
    FragColor = vec4(col, 1.0);
}
