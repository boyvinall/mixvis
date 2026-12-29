#version 330 core

in vec2 vUV;
out vec4 FragColor;

uniform vec2      uResolution;
uniform float     uTime;
uniform float     uBass;
uniform float     uMid;
uniform float     uHigh;
uniform float     uBeat;
uniform float     uParam1; // Raster displacement amplitude
uniform float     uParam2; // Feedback trail persistence
uniform float     uParam3; // Video synth hue shift
uniform sampler2D uPrevFrame;

const float TAU = 6.28318530718;

vec3 palette(float t) {
    vec3 a = vec3(0.45, 0.44, 0.52);
    vec3 b = vec3(0.52, 0.48, 0.44);
    vec3 c = vec3(1.0, 1.0, 1.0);
    vec3 d = vec3(0.15, 0.42, 0.72);
    return a + b * cos(TAU * (c * t + d));
}

void main() {
    vec2 p = vUV * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);

    // Feedback drift gently pulls previous Rutt-Etra lines upward and inward.
    vec2 fbUV = (vUV - 0.5) * (0.986 - 0.006 * uBass) + 0.5;
    fbUV.y -= 0.0025;
    vec3 prev = texture(uPrevFrame, clamp(fbUV, 0.002, 0.998)).rgb;
    float decay = mix(0.84, 0.94, uParam2);
    prev *= decay;

    // Synthesize horizontal Rutt-Etra raster scanlines displaced by audio-reactive wave.
    float lines = 26.0;
    float rowID = floor(vUV.y * lines);
    float rowNorm = (rowID + 0.5) / lines;
    float rowY = rowNorm * 2.0 - 1.0;

    float amp = mix(0.12, 0.34, uParam1) * (0.55 + 0.85 * uBass);
    float wave = sin(p.x * 2.6 + rowID * 0.45 - uTime * 2.2)
               * cos(p.x * 1.4 - rowID * 0.25 + uTime * 1.3);
    float env = exp(-pow(p.x * 0.72, 2.0)) * exp(-pow(rowY * 1.05, 2.0));
    float dispY = rowY + wave * amp * env;

    float dist = abs((vUV.y * 2.0 - 1.0) - dispY);
    float lineCore = exp(-dist * 110.0) * (0.55 + 0.85 * uBeat);
    float lineHalo = exp(-dist * 26.0) * (0.22 + 0.35 * uMid);

    vec3 colLine = palette(uParam3 * 0.5 + rowNorm * 0.65 + wave * 0.2 + uTime * 0.09);
    vec3 synth = colLine * (lineCore + lineHalo);

    // Occasional bright crest sparkle tied to high frequencies.
    float crest = smoothstep(0.65, 1.0, abs(wave)) * lineCore * uHigh * 0.9;
    synth += vec3(0.95, 0.98, 1.0) * crest;

    vec3 col = max(prev, vec3(0.0)) + synth * 0.65;
    col = col / (1.0 + col * 0.22);
    FragColor = vec4(col, 1.0);
}
