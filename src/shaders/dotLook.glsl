// ═══════════════════════════════════════════════════════════════════
//  DOT LOOK — the loading sphere's look, shared by every particle shader
//  (config.dotLook; the same maths as the sphere's own shader in
//  src/site/dotSphere.js). The per-section values arrive packed in five
//  vec4s (src/particles/dotLook.js → LOOK_SLOTS):
//    [0] size, sizeJitter, minSize, softness
//    [1] backSize, back, rim, rimPow
//    [2] twinkle, twinkleSpeed, dimSpread, gain
//    [3] polePow, poleFloor, jitter, bandStrength
//    [4] floor, floorBottom, densityPow, gap
//  Needs `uTime` declared before it is included.
// ═══════════════════════════════════════════════════════════════════

uniform float uLookOn;     // 0 = the old look, 1 = the sphere's
uniform float uLookColor;  // the sphere's colours by height: 1 = on, 0 = keep the site's own colours
uniform vec3  uLookTop;    // top half at mid-height
uniform vec3  uLookCap;    // top half toward the top
uniform vec3  uLookAccent; // a share of the top half's dots
uniform vec3  uLookBottom; // the bottom half (and a few top-half dots)
uniform vec3  uLookMix;    // x = where `top` turns into `cap` (0..1 up the top half), y = accent share, z = share of top dots in the bottom colour

// Colour of a dot at height y (-1 = the bottom of its shape … 1 = its top).
// r1, r2: two random numbers 0..1 of the dot's own.
vec3 lookColour(float y, float r1, float r2) {
  vec3 top = mix(uLookTop, uLookCap, smoothstep(uLookMix.x, 1.0, y));
  float r5 = fract(r1 * 7.13 + r2 * 3.71);
  top = mix(top, uLookAccent, step(r5, uLookMix.y) * (0.5 + 0.5 * r1));
  top = mix(top, uLookBottom, step(1.0 - uLookMix.z, r1));
  return y > 0.0 ? top : uLookBottom;
}

// The chance (0..1) of keeping a dot at height y: thinner toward the middle,
// nearly empty right at it (the sphere's dark equator), × strength.
// band = (floor top, floor bottom, power, gap).
float lookKeep(float y, vec4 band, float strength) {
  float ay = abs(y);
  float fl = y > 0.0 ? band.x : band.y;
  float keep = fl + (1.0 - fl) * pow(max(ay, 1e-4), band.z);
  if (band.w > 0.0) keep *= 0.15 + 0.85 * smoothstep(0.0, band.w, ay);
  return mix(1.0, keep, strength * uLookOn);
}

// Brightness by height: |y|^polePow, never below poleFloor (1 when polePow is 0).
float lookPole(float y, float polePow, float poleFloor) {
  return max(pow(max(abs(y), 1e-4), polePow), poleFloor);
}

// Brightness flicker (1 = full, down to 1 - strength), each dot at its own pace.
float lookTwinkle(float strength, float speed, float r, float phase) {
  return 1.0 - strength * (0.5 + 0.5 * sin(uTime * speed * (0.6 + r) + phase));
}

// Each dot's own brightness: most fainter, a few bright.
float lookOwn(float r, float spread) {
  return mix(1.0 - spread, 1.0, r * r);
}

// The sprite's size ÷ the dot's visible width (its width at half brightness)
// for a gaussian of this softness (1 = a crisp disc).
float lookSprite(float softness) {
  return softness > 0.0 ? sqrt(softness / 0.6931) : 1.0;
}

// The sphere's tiny wander: a loop of its own per dot (multiply by the jitter).
vec3 lookWander(float phase) {
  return vec3(sin(uTime * 0.9 + phase), sin(uTime * 1.1 + phase * 1.7), cos(uTime * 0.8 + phase * 2.3));
}
