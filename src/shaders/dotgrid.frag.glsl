// ═══════════════════════════════════════════════════════════════════
//  DOT GRID FRAGMENT SHADER
//  Runs for every pixel of the screen and decides whether that pixel is
//  part of one of the tiny background dots — and how bright that dot is.
//
//  Picture graph paper: the screen is cut into little square cells, and
//  each cell holds one tiny round dot in its centre. Every dot gets its
//  own random brightness, which re-rolls many times a second — a faint,
//  living "static" that keeps the black from looking flat.
//
//  Under the dots sits the DEPTH LIGHT: a very faint glow coming down from
//  the top edge of the screen, like sunlight through the surface. Near the
//  surface it's a wide ice-blue wash; the deeper the page goes, the shorter
//  and darker it gets (teal → navy), until the water is black and the
//  particles are the only light. Its colours are worked out on the CPU once
//  per depth change (DotGrid.js) — here we only shape it on the screen.
// ═══════════════════════════════════════════════════════════════════

uniform float uPitch;      // size of one cell = distance between dots (device px)
uniform float uDotSize;    // dot diameter as a share of the cell (0..1)
uniform float uBrightness; // brightest a dot can be (0..1) — keep it faint
uniform float uSeed;       // changes every flicker step → new random brightness per dot
uniform float uFlicker;    // 0 = still pattern … 1 = every dot re-rolls each step
uniform float uVignette;   // 0..1: how much dimmer the dots are at the screen edges
uniform float uIntro;      // 0 = hidden … 1 = fully faded in
uniform vec2  uResolution; // screen size in device px

// ── Depth light ──
uniform float uGlowOn;   // 0 = the glow is black at this depth: skip it entirely
uniform vec3  uGlowTop;  // its colour right at the top edge (already at its faint brightness)
uniform vec3  uGlowTail; // …and the deeper, dimmer colour it turns as it fades out
uniform vec2  uGlowSize; // x: half-width, y: how far down it reaches (both in screen heights)
uniform float uGlowLift; // dots right under the glow are up to (1 + this) × brighter
uniform float uGrain;    // faint still grain, as a share of the glow's own brightness

// A cheap "random number" from a cell's position: the same cell + seed
// always gives the same value (0..1), neighbouring cells look unrelated.
// (It multiplies by SMALL numbers first, so it stays precise even for the
//  thousands of cells on a 4K screen — no repeating patterns.)
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  // ── 1. The depth light: how much of it reaches this pixel (0..1) ──
  // Measured from the middle of the top edge, in screen heights (so it keeps
  // the same shape on a wide monitor and a tall phone), then squashed into
  // an ellipse: 0 at the top centre … 1 at the glow's edge.
  float near = 0.0; // 1 at the top centre … 0 at the glow's edge and beyond
  if (uGlowOn > 0.5) {
    vec2 fromTop = vec2(gl_FragCoord.x - 0.5 * uResolution.x, uResolution.y - gl_FragCoord.y) / uResolution.y;
    near = clamp(1.0 - length(fromTop / uGlowSize), 0.0, 1.0);
  }
  float glow = near * near; // soft falloff that reaches zero smoothly at the edge

  // ── 2. The dot in this pixel's cell ──
  // gl_FragCoord = this pixel's position on screen, in device pixels.
  // Dividing by the pitch tells us which cell we're in (floor) and where
  // inside that cell we are (fract: 0..1 → shifted to -0.5..0.5).
  vec2 cellPos = gl_FragCoord.xy / uPitch;
  vec2 cell = floor(cellPos);
  vec2 local = fract(cellPos) - 0.5;

  // Distance from the dot's centre in pixels, and the dot's radius.
  float distPx = length(local) * uPitch;
  float radiusPx = uDotSize * uPitch * 0.5;
  // 1 inside the dot, 0 outside, with a 1-pixel anti-aliased edge.
  float dotMask = clamp(radiusPx - distPx + 0.5, 0.0, 1.0);
  // Most pixels are between dots and outside the glow: skip them (saves GPU work).
  if (dotMask <= 0.0 && glow <= 0.0) discard;

  // This dot's random brightness: a fixed value (still pattern) blended
  // with one that re-rolls every flicker step (uFlicker: 0 still … 1 live).
  // (the seed is turned into a SMALL offset — the random function is only
  //  precise for modest numbers, big ones would make the pattern blocky)
  float still = hash(cell + 3.71);
  vec2 seedOffset = fract(uSeed * vec2(0.6180339, 0.7548777)) * 61.0;
  float live = hash(cell + seedOffset);
  float rnd = mix(still, live, uFlicker);

  // Vignette: full brightness in the middle, dimmer toward the edges.
  vec2 uv = gl_FragCoord.xy / uResolution - 0.5;      // -0.5..0.5, centre = 0
  float edge = length(uv * 2.0);                       // 0 centre … ~1.4 corners
  float vignette = 1.0 - uVignette * smoothstep(0.2, 1.4, edge);

  // White dot at a faint opacity; dots under the light catch a little more of it.
  float dotAlpha = dotMask * rnd * uBrightness * vignette * uIntro * (1.0 + uGlowLift * glow);

  // ── 3. The light's colour here ──
  // Its surface colour at the top, sinking toward the deeper colour as it fades.
  vec3 light = mix(uGlowTail, uGlowTop, near) * glow * uIntro;
  if (glow > 0.0) {
    // Still grain + dither, both fixed to the pixel (nothing moves). The glow
    // is only a handful of 8-bit steps tall, so without them it would show
    // as rings: ±1/255 of noise smooths the steps away, and the grain (scaled
    // by the light itself) gives it a faint watery texture where it's brightest.
    // (n1 + n2 and n1 - n2 are two unrelated, softly peaked -1..1 noises)
    float n1 = hash(gl_FragCoord.xy + 17.17);
    float n2 = hash(gl_FragCoord.xy + 71.31);
    light *= 1.0 + uGrain * (n1 - n2);
    light = max(light + (n1 + n2 - 1.0) / 255.0, 0.0);
  }

  // ── 4. Dot over light, as "premultiplied" colour + opacity ──
  // The canvas is transparent over the page's black, so the light is written
  // as its own colour at the opacity of its brightest channel (on black that
  // shows exactly `light`), and the white dot is laid over it.
  float lightAlpha = max(light.r, max(light.g, light.b));
  gl_FragColor = vec4(vec3(dotAlpha) + light * (1.0 - dotAlpha), dotAlpha + lightAlpha * (1.0 - dotAlpha));
}
