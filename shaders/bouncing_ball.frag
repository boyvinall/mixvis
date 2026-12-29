#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uParam1; // Bounce speed / tempo
uniform float uParam2; // Ball radius scale
uniform float uParam3; // Palette shift (classic Amiga red/white <-> neon cyan/magenta)

const float TAU = 6.28318530718;

mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 palette(float t) {
    vec3 a = vec3(0.50, 0.46, 0.56);
    vec3 b = vec3(0.50, 0.46, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.02, 0.34, 0.68);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    p.x *= aspect;

    // Subtle retro synth background grid.
    float gridY = -0.72;
    vec3 bg = vec3(0.025, 0.02, 0.055);
    float wallGrid = max(
        smoothstep(0.95, 1.0, abs(sin(p.x * 5.0 * 3.14159))),
        smoothstep(0.95, 1.0, abs(sin(p.y * 5.0 * 3.14159)))
    );
    vec3 gridCol = mix(vec3(0.58, 0.18, 0.72), vec3(0.14, 0.82, 1.0), uParam3);
    bg += gridCol * wallGrid * 0.22 * (0.65 + 0.35 * uMid);

    // Parabolic bounce path sweeping left <-> right across the screen.
    float speed = mix(0.65, 1.55, uParam1);
    float radius = mix(0.22, 0.38, uParam2);
    float maxX = aspect - radius - 0.12;
    float bounceX = sin(uTime * speed * 0.55) * maxX;

    // Parabolic vertical arc hitting floor line cleanly.
    float phase = fract(uTime * speed * 0.65);
    float arc = 4.0 * phase * (1.0 - phase); // 0 at impact, 1 at apex
    float bounceHeight = 0.88 + 0.16 * uBass;
    float floorContact = gridY + radius * 0.88;
    float bounceY = floorContact + arc * bounceHeight;

    // Subtle squash-and-stretch on floor impact.
    float impact = exp(-arc * 10.0);
    vec2 ballScale = vec2(1.0 + 0.22 * impact, 1.0 - 0.20 * impact);

    // Soft contact shadow directly underneath the ball on the floor.
    vec2 sp = (p - vec2(bounceX, gridY + 0.04)) / vec2(radius * (0.85 + 0.65 * arc), 0.09);
    float shadow = exp(-dot(sp, sp) * 2.2) * mix(0.78, 0.22, arc);

    vec3 col = bg;
    // Perspective floor band below gridY.
    if (p.y < gridY) {
        float depth = max(gridY - p.y, 0.02);
        vec2 fp = vec2(p.x / (depth + 0.22), 0.4 / (depth + 0.12) + uTime * 0.8);
        float fg = max(
            smoothstep(0.92, 1.0, abs(sin(fp.x * 4.5))),
            smoothstep(0.92, 1.0, abs(sin(fp.y * 4.5)))
        );
        col = mix(vec3(0.015, 0.015, 0.04), gridCol * 0.55, fg * exp(-depth * 2.0));
        col *= 1.0 - shadow * 0.82;
    }

    // Sphere intersection with squash-and-stretch.
    vec2 local = (p - vec2(bounceX, bounceY)) / (radius * ballScale);
    float r2 = dot(local, local);
    if (r2 < 1.0) {
        float z = sqrt(max(0.0, 1.0 - r2));
        vec3 n = normalize(vec3(local, z));

        // Spin surface normal around Y and tilted X axes.
        vec3 sn = n;
        sn.xz *= rot(uTime * speed * 2.6);
        sn.yz *= rot(0.32 + sin(uTime * speed * 0.55) * 0.25);

        // Classic checkered boing-ball longitude/latitude facets.
        float lon = atan(sn.z, sn.x);
        float lat = asin(clamp(sn.y, -1.0, 1.0));
        float check = mod(floor(lon * 4.0 / 3.14159) + floor(lat * 4.0 / 3.14159), 2.0);

        vec3 redWhiteA = vec3(0.96, 0.14, 0.18);
        vec3 redWhiteB = vec3(0.96, 0.96, 0.98);
        vec3 neonA = palette(uParam3 * 0.5 + uTime * 0.08 + lat * 0.25);
        vec3 neonB = mix(vec3(0.95, 0.98, 1.0), palette(uParam3 * 0.5 + 0.45), 0.35);

        vec3 surfA = mix(redWhiteA, neonA, uParam3);
        vec3 surfB = mix(redWhiteB, neonB, uParam3);
        vec3 albedo = mix(surfA, surfB, check);

        // Key light + rim light + glossy specular highlight.
        vec3 lightDir = normalize(vec3(-0.45, 0.62, 0.72));
        vec3 viewDir = vec3(0.0, 0.0, 1.0);
        float diff = max(dot(n, lightDir), 0.0);
        vec3 halfDir = normalize(lightDir + viewDir);
        float spec = pow(max(dot(n, halfDir), 0.0), 48.0);
        float rim = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);

        col = albedo * (0.28 + 0.85 * diff)
            + vec3(1.0) * spec * (0.75 + 0.45 * uHigh)
            + mix(gridCol, albedo, 0.4) * rim * (0.45 + 0.65 * uBeat);
    } else {
        // Subtle atmospheric halo behind moving ball.
        float halo = exp(-(sqrt(r2) - 1.0) * 6.5) * (0.18 + 0.32 * uBeat);
        col += mix(vec3(1.0, 0.25, 0.35), gridCol, uParam3) * halo;
    }

    col = col / (1.0 + col * 0.32);
    FragColor = vec4(col, 1.0);
}
