// ═══════════════════════════════════════════════════════════════════
//  PARTICLE VERTEX SHADER
//  Runs once for EVERY particle, every frame, on the GPU.
//  Its job: decide WHERE the particle is on screen and HOW BIG it is.
//
//  The big idea: there is ONE particle cloud for the whole site. Each
//  particle always knows a few places it could be —
//    • `position`  → its spot in target A (the shape we're leaving)
//    • `aTarget`   → its spot in target B (the shape we're going to)
//    • `aScatter`  → its spot in the starfield-like "scatter" cloud
//    • `aMid`      → its spot in a custom in-between (the custom cluster)
//    • …or a "directional cloud" computed right here from its shape position
//  uProgress slides it from A to B along one of four paths (see uPath).
//  Scroll transitions use the "disperse" path: the model swells and
//  dissolves into fine dust across the screen, then the dust gathers
//  into the next model.
//  JavaScript decides what A and B are: a waiting dust, the hero
//  planet, the next section's model…
// ═══════════════════════════════════════════════════════════════════

#define PI 3.14159265

#include ./noise.glsl

// ── Uniforms: one value shared by all particles, sent from JavaScript ──
uniform float uTime;          // seconds since the page started
uniform float uPixelRatio;    // 1 on normal screens, 2 on retina
uniform float uSize;          // base dot size in CSS pixels
uniform float uHalo;          // model dots: the sprite grows by this × the core, to hold a soft halo
uniform float uHaloA;         // target A's halo × (0 = crisp dots only)
uniform float uHaloB;         // …target B
uniform float uShareA;        // the share of dots target A shows (spacing: the rest stay hidden)
uniform float uShareB;        // …target B
uniform float uMaxSize;       // a dot is never drawn bigger than this (CSS px) — no blobs
uniform float uMinSize;       // …or smaller than this (device px) — tinier dots flicker as they move
uniform float uWhiteDotSize;  // CSS px size of the loading screen's white dots (kept small)
uniform float uWhiteAlpha;    // opacity of the loading screen's white dots
uniform float uBigAlpha;      // brightness of the smallest dots (config.particles.dimAlpha; the biggest are full)
uniform float uScaleTop;      // the biggest aSize (config.particles.scaleTop)
uniform float uAlpha;         // overall opacity
uniform vec2  uFog;           // x = fully visible distance, y = fully faded distance
uniform float uDepthSize;     // waiting dust only: how much distance shrinks a dot (kept small)
uniform float uPerspective;   // models: 0 = every dot the same size, 1 = real perspective (near = bigger)
uniform float uDriftAmp;      // how far each dot wobbles while idle
uniform float uDriftSpeed;    // how fast it wobbles

// Journey controls
uniform mat4  uMatrixA;       // where target A sits/rotates in the world
uniform mat4  uMatrixB;       // where target B sits/rotates in the world
uniform float uAlphaA;        // opacity of target A (e.g. the faint big planet)
uniform float uAlphaB;        // opacity of target B
uniform float uProgress;      // 0 = at A … 1 = at B
uniform float uPath;          // 0 = "legs": A → in-between → B, pausing in between
                              // 1 = "arc":  one continuous swoop A → (through the in-between) → B
                              // 2 = "direct": straight from A to B
                              // 3 = "disperse": A swells into dust across the screen,
                              //     the dust gathers into B (scroll transitions)
uniform float uMidMode;       // the in-between stop: 0 = aMid (custom cluster),
                              //   1 = full-screen starfield scatter (hero entrance),
                              //   2 = directional cloud (scroll transitions)
uniform float uArcSmooth;     // "arc" timing: 0 = fast burst then settle, 1 = smooth in-out (scroll)
uniform float uLegSplit;      // "legs" only: where the in-between sits in the journey (0..1)
uniform float uBurst;         // "arc" only: >1 throws particles further out mid-flight
uniform float uScatter;       // extra "dissolve" into a soft cloud (contact section outro)
uniform float uStagger;       // how spread out in time the particles move
uniform float uHold;          // "legs" only: how long everything stays in the in-between
uniform float uTurbulence;    // how far particles swing sideways mid-flight
uniform float uScatterSize;   // size multiplier while scattered (star-like)
uniform float uScatterAlpha;  // opacity multiplier while scattered
uniform float uTwinkle;       // twinkle strength while scattered

// Directional cloud (scroll transitions, see config.particles.transition)
uniform vec2  uCloudExpand;   // particles swell away from the model centre by this × (random in range)
uniform float uCloudDrift;    // how far the cloud travels toward the next model (0..1)
uniform float uCloudNoise;    // organic 3D noise displacement (world units)
uniform float uCloudNoiseScale; // size of the noise swirls
uniform float uCloudAlpha;    // cloud brightness vs a formed model
uniform float uOutroExpand;   // contact outro: how much the model swells
uniform float uOutroAlpha;    // contact outro: brightness of the dissolved cloud

// Disperse path (scroll transitions, see config.particles.transition)
uniform vec2  uDisperseWindow; // part of the transition (0..1) during which the dust swells and gathers
uniform float uDispersePower;  // higher = the shape holds longer, the dust phase is shorter and sharper
uniform vec2  uSwapWindow;     // part of the transition during which particles switch from shape A to B
uniform vec2  uDisperseExpand; // EXTRA swell at full dispersal: distance from the centre × (1 + this), random in range
uniform float uDisperseSpread; // extra random scatter, as a share of HALF the screen height
uniform float uDisperseDepth;  // 0..1: how much the dust spreads toward/away from you (low = no fly-through)
uniform float uDisperseNoise;  // organic swirl of the dust (world units)
uniform float uDisperseSize;   // dot size × this at full dispersal (fine dust)
uniform float uDisperseAlpha;  // brightness × this at full dispersal
uniform float uDustShare;      // share of ALL the dots shown at full dispersal (the shapes' hidden ones fade in as dust)

// Clarity: sparkle + depth cue
uniform float uSparkleSize;   // each dot gently pulses in size by ± this share…
uniform float uSparkleAlpha;  // …and in brightness by ± this share…
uniform float uSparkleSpeed;  // …this fast (radians per second, randomised per dot)
// Per-shape look (a section's `style` in config.js; by default: scale 1, tint 0)
uniform float uDotScaleA;     // shape A's dots × this (a flat painted scene draws them bigger)
uniform float uDotScaleB;     // shape B's …
uniform float uSparkleScaleA; // shape A's shimmer × this
uniform float uSparkleScaleB; // shape B's shimmer × this
uniform float uTintA;         // shape A: share of purple tint (0 = palette only)
uniform float uFlowA;         // shape A: share of the launch flow (0 = off; ParticleSystem.setFlow)
uniform float uFlowB;         // shape B: …
uniform float uCalmA;         // shape A: share of the idle wobble it gives up (its calm style, or its flow)
uniform float uCalmB;         // shape B: …
uniform vec2 uFlowCurve[4];   // the trail's centre line (cubic Bezier), in the shape's own units
uniform float uFlowHorizon;   // the waterline (shape units): the sea is below it
uniform vec3  uFlowSwirl;     // where the exhaust lands: the sea winds round this point (xy), flattened by z
uniform vec4 uFlowLook;       // x = trail speed, y = slide length, z = sea speed (units/s), w = still end of the trail (t)
uniform float uTintB;         // shape B: same
uniform vec3  uTintDeep;      // the tint's dark purple…
uniform vec3  uTintLight;     // …and light purple (warm areas get the lighter one)
// Image colours (shapes sampled from a picture, see src/particles/imageShape.js)
uniform float uSourceA;       // shape A: 0 = palette shading, 1 = each dot's own colour from the picture (aColorA)
uniform float uSourceB;       // shape B: same (aColorB)
uniform float uPrevSourceA;   // replacement morph: the OLD shape A's source (e.g. 0 for a procedural stand-in)
uniform float uPrevSourceB;   // same for target B
uniform float uBackDim;       // the far side of a model is up to this much dimmer (0 = off)
uniform float uModelRadius;   // half the size of a model before its layout scale (world units)
// Depth + rim (like a dotted sphere: back dots small and dull, front ones big
// and bright, and the outline traced brighter where the surface turns away)
uniform float uDepthRA;       // target A's own depth: half its extent along the view, world units (set every frame)
uniform float uDepthRB;       // …target B
uniform vec3  uDepthCA;       // target A's middle in the world (its depth is measured round it)
uniform vec3  uDepthCB;       // …target B
uniform float uDepthA;        // target A's depth-cue strength (layout.depth: 0 = off, 1 = full)
uniform float uDepthB;        // …target B
uniform vec2  uDepthScale;    // dot size × at the very back … at the very front
uniform float uRimA;          // target A's rim strength (layout.rim: 0 = off)
uniform float uRimB;          // …target B
uniform vec3  uRimLook;       // x: face dimming, y: rim brightening, z: rim size boost (at strength 1)

// Visibility: during the loading screen only some particles form the digit; the
// rest are "parked" as faint dust. aRank decides who is visible.
uniform float uVisibleA;      // share of particles visible in target A (0..1)
uniform float uVisibleB;      // share of particles visible in target B (0..1)
uniform float uExtraA;        // the extra particles (aRank > 1): 1 = target A is a shape that brings them (the hero scene)
uniform float uExtraB;        // …target B
uniform float uParkedAlpha;   // brightness of parked particles
uniform float uParkedRank;    // only particles with aRank below this show as parked dust (the rest stay hidden)
uniform float uWhiteA;        // 1 = target A is drawn plain white (waiting dust)
uniform float uWhiteB;        // 1 = target B is drawn plain white
uniform float uBreath;        // 0..1 "still alive" pulse while the loading screen waits
uniform vec3  uBreathCenter;  // the point the breathing swells around

// Replacement morph: when a real model arrives late it blends in over the
// procedural one (aPrevA/B = old shape, position/aTarget = new shape).
uniform float uReplaceA;      // 0 = showing the old shape A … 1 = the new one
uniform float uReplaceB;      // same for target B

// Model lighting (see config.shading)
uniform vec3  uLightDir;      // direction the warm key light comes from (normalised)
uniform vec3  uWarm;          // lit side colour (palette orange)
uniform vec3  uWarmHi;        // hot spots facing the light (gold)
uniform vec3  uCool;          // shadow side colour (palette blue)
uniform vec3  uCoolHi;        // rim glints on the shadow side (sky blue)
uniform vec3  uPale;          // pale dots on the lit side (palette near-white)
uniform float uRegionScale;   // size of the orange / blue areas (lower = bigger)
uniform float uRegionGradient; // gentle gradient along the model's height
uniform float uRegionSoftness; // softness of the border between areas
uniform float uRegionBias;    // > 0 = more orange, < 0 = more blue
uniform float uWhiteShare;    // share of near-white highlight dots
uniform float uColorJitter;   // small per-dot brightness variation
uniform float uRegionDrift;   // how fast the orange / blue areas slowly flow over the model
uniform float uSaturation;    // colour richness: 1 = palette as is, >1 = more vivid
uniform float uGlow;          // overall brightness boost of the model dots (1 = none)
uniform float uShadow;        // brightness of dots facing away from the light
uniform vec2  uDotBrightness; // random per-dot brightness range (min, max)
uniform vec3  uPicDark;       // pictures in the page's colours: their dark parts…
uniform vec3  uPicLight;      // …their bright parts (the blues in between)
uniform float uPicRemap;      // 1 = pictures drawn in uPicDark → uPicLight, 0 = their own colours
uniform float uPicWhite;      // brightness where a picture's pixel starts turning white

// Scatter cloud placement (it is stored in "screen space", see aScatter)
uniform vec3  uViewOrigin;    // the camera's resting position
uniform vec2  uFrustum;       // half-width / half-height of the view, 1 unit away

// Cursor lens (a magnifying glass over the particles, see config.lens)
uniform vec3  uMouse;         // where the cursor ray hits the model's plane (3D world)
uniform float uLensRadius;    // lens size (world units = config lens.radius × the screen height)
uniform float uLensPush;      // how far dots right under the cursor move, as a share of the radius
uniform float uLensLift;      // how much of that push points toward you (vs outward)
uniform float uLensDustPush;  // extra push while the particles are dust between models
uniform float uLensSize;      // CSS px added to the dots right under the cursor
uniform float uLensFade;      // 0..1 overall on/off fade of the effect

// Cursor wake (a short trail behind a FAST cursor, see MouseLens + config.wake)
uniform vec4  uWake[6];       // one stamp each: xyz = point under the cursor (world), w = when it was dropped (uTime)
uniform vec4  uWakeFrom[6];   // …the stamp before it in the same stroke (= the same point for a stroke's first stamp)
uniform float uWakeAmp[6];    // each stamp's strength (0 = empty slot)
uniform float uWakeOn;        // 1 while any stamp is still healing (0 = skip the whole block)
uniform vec4  uWakeShape;     // x = reach, y = push (both × the lens radius), z = lift toward you, w = seconds to heal

// Sonar pulse (rings of light travelling out through a flat shape, see ParticleSystem.pulse)
uniform vec4  uPulse[3];      // one pulse each: x = start (uTime), y / z = strength on target A / B, w = 0 travelling ring, > 0 still swell (its length, s)
uniform vec2  uPulseOn;       // any pulse running on target A / B (0 = skip)
uniform vec4  uPulseShape;    // x = speed, y = band width (shares of the model radius), z = life (s), w = lift (share of the radius)
uniform vec4  uPulseLook;     // x = CSS px added on the crest, y = extra brightness, z = whiten, w = still swell's extra brightness

// ── Attributes: one value PER particle, stored in the geometry ──
// `position` is declared for us by Three.js.
attribute vec3 aTarget;       // position in target B
attribute vec3 aNormalA;      // which way target A's surface faces at this dot
attribute vec3 aNormalB;      // which way target B's surface faces at this dot
attribute vec3 aPrevA;        // previous shape A (replacement morph)
attribute vec3 aPrevB;        // previous shape B (replacement morph)
attribute vec3 aMid;          // custom in-between spot (the custom cluster)
attribute vec3 aColorA;       // target A's own colour at this dot (sRGB 0..1, image shapes only)
attribute vec3 aColorB;       // target B's own colour at this dot
attribute vec3 aScatter;      // scatter spot: x/y = across the screen (-1..1), z = distance
attribute vec3 color;         // this particle's RGB colour (used when it's a "star")
attribute float aRandom;      // a random number 0..1, unique per particle (timing)
attribute float aRank;        // 0..1, fixed order used to pick who is visible (above 1: the hero scene's extra particles)
attribute float aSize;        // per-particle size multiplier: max(1/3, random) × scaleTop

// ── Varyings: values handed from this shader to the fragment shader ──
varying vec3 vColor;
varying float vAlpha;
varying float vSize;
varying float vCore;  // the crisp core's share of the sprite (the rest is halo)          // dot size in device pixels (the fragment shader uses it for a crisp edge)
varying float vWhite;         // 1 = waiting-dust dot (keeps its original soft look), 0 = model dot (crisp)

// The loading sphere's look (config.dotLook): colour by height, thinning
// toward the middle, twinkle, soft gaussian dots
#include ./dotLook.glsl
uniform vec3 uBandA;          // target A's height on screen, for the look: x = middle (world y), y = half-height, z = 1 for a section shape (0 = dust, scatter…: no thinning)
uniform vec3 uBandB;          // …target B
uniform vec4 uLookA[5];       // target A's own look values (its section's; see dotLook.glsl for the packing)
uniform vec4 uLookB[5];       // …target B
varying float vSoft;          // the look's gaussian softness for this dot (0 = the old crisp disc)
varying float vGrowPx;        // the look: device px the cursor lens / sonar crest add to the dot (a flat core, edge kept sharp)
varying float vSprite;        // the look: the sprite's size in device px

// Gives each particle its own start/end time inside a shared 0..1 progress.
// Particles with a small aRandom leave first; big aRandom leave last.
// With stagger = 0 everyone moves together; with 0.5 the cloud peels apart.
float staggered(float progress) {
  return clamp((progress - aRandom * uStagger) / (1.0 - uStagger), 0.0, 1.0);
}

// Colour of a dot sitting on a formed model. Returns rgb + brightness.
// Two looks, blended by `source` (0 = palette, 1 = picture):
//  • PALETTE (every model): colour comes in REGIONS: soft noise patches
//    glued to the model (plus a gentle gradient up the model) decide orange
//    vs blue, so the model shows distinct orange areas and distinct blue
//    areas — not random confetti.
//  • PICTURE (shapes sampled from an image): the dot keeps the colour of the
//    pixel it came from (`imageColour`, already graded for dots on black in
//    imageShape.js) — no orange / blue regions, no white or gold / blue hot
//    spots, no tint, no extra saturation (only the shared uGlow).
// Either way the key light only changes BRIGHTNESS (lit side brighter), so
// the colours stay clean instead of washing out — and an image shape still
// shows its relief.
vec4 shade(vec3 normalWorld, vec3 localPos, vec3 worldPos, float tint, vec3 imageColour, float source, float height, vec4 look2, vec4 look3) {
  // Small per-dot variation so an area never looks flat
  float rnd5 = fract(aRandom * 271.31);
  float jitter = 1.0 + (rnd5 * 2.0 - 1.0) * uColorJitter;

  // ── Light: brightness only ──
  // 1.0 = this bit of surface faces the light, -1.0 = faces away
  float facing = dot(normalWorld, uLightDir);
  float light = mix(uShadow, 1.0, smoothstep(-0.7, 0.7, facing));

  // The picture's own colour… (or its light and shade in the page's blue →
  // white: the hue follows the pixel's brightness, so the plume's billows and
  // the rider's outline still read)
  vec3 picture = imageColour;
  if (uPicRemap > 0.0) {
    float luma = dot(imageColour, vec3(0.299, 0.587, 0.114));
    // (never boosted past the colour itself: a bright blue scaled up clips into cyan)
    vec3 ramp = mix(uPicDark, uPicLight, smoothstep(uPicWhite, uPicWhite + 0.35, luma)) * clamp(luma / 0.6, 0.35, 1.0);
    picture = mix(imageColour, ramp, uPicRemap);
  }
  vec3 colour = picture * jitter;

  // …or the palette look (skipped entirely on a pure picture shape, which
  // also saves the noise lookup).
  if (source < 1.0) {
    // ── Region: orange or blue? ──
    // (the noise slowly moves with time, so the colour areas gently flow)
    float region = snoise(localPos * uRegionScale + vec3(5.2, 1.3, 7.7) + vec3(0.0, uTime * uRegionDrift, uTime * uRegionDrift * 0.6))
                 + localPos.y * uRegionGradient * 0.5
                 + uRegionBias;
    float warmth = smoothstep(-uRegionSoftness, uRegionSoftness, region);
    vec3 palette = mix(uCool, uWarm, warmth);
    palette *= jitter;

    // ~15% near-white highlight dots
    float rnd3 = fract(aRandom * 7919.123);
    palette = mix(palette, uPale, step(1.0 - uWhiteShare, rnd3) * 0.9);

    // the few spots facing the light head-on glow gold (or sky blue in blue areas)
    palette = mix(palette, mix(uCoolHi, uWarmHi, warmth), smoothstep(0.8, 1.0, facing) * 0.45);

    // Optional purple tint for this shape (the logo's 'tinted' colour mode):
    // blend toward a purple range — darker in blue areas, lighter in warm ones.
    palette = mix(palette, mix(uTintDeep, uTintLight, warmth), tint);

    // Richer colour: push it away from grey (saturation > 1 = more vivid).
    float grey = dot(palette, vec3(0.299, 0.587, 0.114));
    palette = max(mix(vec3(grey), palette, uSaturation), 0.0);

    // source 0 → exactly the palette colour (shapes without a picture look
    // just as before)
    colour = mix(palette, colour, source);
  }

  float rnd4 = fract(aRandom * 3571.77);
  float dotBrightness = mix(uDotBrightness.x, uDotBrightness.y, rnd4);
  float gain = uGlow;

  // The sphere's look: each dot's own brightness spread, gain and
  // brightness by height (look2 / look3: the target's values), and (if
  // uLookColor) colour by the dot's height in its shape (blue top, orange
  // bottom) — a picture then keeps shaping its dots through its own
  // brightness (the sea's lines, the plume's billows), not its hues.
  if (uLookOn > 0.0) {
    float luma = dot(imageColour, vec3(0.299, 0.587, 0.114));
    float tone = mix(1.0, clamp(luma / 0.55, 0.3, 1.6), source);
    vec3 look = lookColour(height, fract(aRandom * 523.71), fract(aRandom * 91.137)) * tone;
    colour = mix(colour, look, uLookColor);
    // the section's own values: brightness spread, gain, brightness by height
    dotBrightness = mix(dotBrightness, lookOwn(rnd4, look2.z), uLookOn);
    gain = mix(uGlow, look2.w, uLookOn);
    light *= mix(1.0, lookPole(height, look3.x, look3.y), uLookOn);
  }
  // (brightened without changing its hue: a channel pushed past 1 would clip
  //  and turn #2875C8 toward cyan, so the whole colour is scaled back instead)
  vec3 lit = colour * gain;
  float top = max(lit.r, max(lit.g, lit.b));
  if (top > 1.0) lit /= top;
  return vec4(lit, light * dotBrightness);
}

// Sonar pulses on one target, measured in the shape's OWN space: the
// distance from its centre across its flat XZ plane (where the sonar rings
// lie), so the layout's tilt and spin carry the wave just like the rings.
// `onB` picks the pulse strength for target B (1) or A (0).
// Returns x = crest (a bright band travelling outward, fading as it goes),
//         y = still swell (reduced motion: the whole shape, nothing moves).
vec2 sonarPulse(vec3 local, float onB) {
  float r = length(local.xz) / uModelRadius; // 0 at the emitter … 1 at the outer ring
  // The emitter ball is hundreds of dots packed tight: at full crest they'd
  // merge into one white blob, so the source only glows softly and the
  // rings carry the pulse.
  float rings = mix(0.3, 1.0, smoothstep(0.04, 0.09, r));
  vec2 wave = vec2(0.0);
  for (int i = 0; i < 3; i++) {
    vec4 p = uPulse[i];
    float amp = mix(p.y, p.z, onB);
    float age = uTime - p.x;
    if (amp <= 0.0 || age < 0.0) continue;
    if (p.w > 0.0) {
      // one slow breath in and out
      wave.y += amp * sin(PI * clamp(age / p.w, 0.0, 1.0));
      continue;
    }
    float life = clamp(age / uPulseShape.z, 0.0, 1.0);
    float crest = age * uPulseShape.x; // how far out the wave has travelled
    // sharp leading edge, softer tail behind it (the water it just passed)
    float band = (r - crest) / (uPulseShape.y * mix(1.0, 2.2, step(r, crest)));
    wave.x += amp * exp(-band * band) * (1.0 - life) * smoothstep(0.0, 0.08, age) * rings;
  }
  return min(wave, vec2(1.25));
}

// ── Launch flow (the hero scene; ParticleSystem.setFlow) ──────────
// The trail's centre line, a cubic Bezier through uFlowCurve (shape units),
// and its direction.
vec2 flowCurve(float t) {
  float s = 1.0 - t;
  return s * s * s * uFlowCurve[0] + 3.0 * s * s * t * uFlowCurve[1] + 3.0 * s * t * t * uFlowCurve[2] + t * t * t * uFlowCurve[3];
}

vec2 flowTangent(float t) {
  float s = 1.0 - t;
  return 3.0 * s * s * (uFlowCurve[1] - uFlowCurve[0]) + 6.0 * s * t * (uFlowCurve[2] - uFlowCurve[1]) + 3.0 * t * t * (uFlowCurve[3] - uFlowCurve[2]);
}

// Moves a dot a little along the scene's flow. Below the waterline the sea
// drifts left along its lines; above it, the dot follows the trail away from
// the rocket (the direction at the nearest point of its centre line). Each
// dot slides uFlowLook.y and starts over (staggered by aRandom), fading in
// and out at the ends (`fade`), so the restart never shows and the shape
// keeps its density. The rocket end of the trail stays still.
vec3 flowAlong(vec3 p, float amount, out float fade) {
  fade = 1.0;
  bool sea = p.y < uFlowHorizon;
  vec2 dir = vec2(-1.0, 0.0);
  float len = uFlowLook.y;
  // How lively this dot is: most right behind the rocket, less and less the
  // further it is from it — down the plume, out from its core, and along
  // the sea away from where the plume stands.
  float lively;
  if (!sea) {
    float bestT = 0.0; float bestD = 1e9;
    for (int i = 0; i <= 32; i++) { float t = float(i) / 32.0; vec2 d = flowCurve(t) - p.xy; float dd = dot(d, d); if (dd < bestD) { bestD = dd; bestT = t; } }
    if (bestT > uFlowLook.w) return p;
    dir = -normalize(flowTangent(bestT));
    float nearRocket = smoothstep(0.1, 0.95, bestT);
    lively = mix(0.42, 1.5, nearRocket * nearRocket) / (1.0 + bestD / (len * len * 6.0));
  } else {
    // The sea is the same stream, carried on: it winds slowly round the
    // point where the exhaust lands and drifts outward, at the pace the
    // plume has reached down there — slower still further out.
    vec2 e = vec2(p.x - uFlowSwirl.x, (p.y - uFlowSwirl.y) / uFlowSwirl.z);
    dir = normalize(vec2(e.y, -e.x * uFlowSwirl.z) + 0.3 * vec2(e.x, e.y * uFlowSwirl.z) + vec2(-1e-4, 0.0));
    lively = 0.06 + 0.36 * exp(-length(e) / (len * 16.0));
  }
  // (a dot's own speed never changes, so its cycle stays smooth)
  float phase = fract(fract(aRandom * 97.31) + uTime * uFlowLook.x * lively / len);
  fade = mix(1.0, smoothstep(0.0, 0.18, phase) * smoothstep(1.0, 0.82, phase), amount);
  return p + vec3(dir * (phase - 0.5) * len * mix(0.5, 1.25, min(lively, 1.0)) * amount, 0.0);
}

void main() {
  // ── 1. The candidate positions, all in world space ────────────────
  // Replacement morph: blend from the old shape to the new one (staggered),
  // e.g. procedural planet → real model arriving late. Normally uReplace = 1.
  float replaceA = smoothstep(0.0, 1.0, staggered(uReplaceA));
  float replaceB = smoothstep(0.0, 1.0, staggered(uReplaceB));
  vec3 localA = mix(aPrevA, position, replaceA);
  vec3 localB = mix(aPrevB, aTarget, replaceB);
  // The launch scene streams (flowAlong) — only on the slot showing it
  float flowFadeA = 1.0;
  float flowFadeB = 1.0;
  if (uFlowA > 0.0) localA = flowAlong(localA, uFlowA, flowFadeA);
  if (uFlowB > 0.0) localB = flowAlong(localB, uFlowB, flowFadeB);
  // The look's tiny wander (jitter, in shape radii), each target its own;
  // calm shapes (thin painted lines, the flowing hero) wander less
  if (uLookOn > 0.0) {
    vec3 wander = lookWander(aRandom * 6.2831) * uModelRadius * uLookOn;
    localA += wander * uLookA[3].z * (1.0 - 0.85 * uCalmA);
    localB += wander * uLookB[3].z * (1.0 - 0.85 * uCalmB);
  }
  // The colour look travels with each particle: e.g. the procedural stand-in's
  // palette look → the picture's own colours, as each dot moves to its new spot.
  float sourceA = mix(uPrevSourceA, uSourceA, replaceA);
  float sourceB = mix(uPrevSourceB, uSourceB, replaceB);
  vec3 shapeA = (uMatrixA * vec4(localA, 1.0)).xyz;
  vec3 shapeB = (uMatrixB * vec4(localB, 1.0)).xyz;

  // Sonar pulse (Soundings): the crest lifts the dots a little along the
  // shape's own up axis — the matrix's Y column, so the tilt and scale come
  // with it. Only computed while a pulse runs on that target; otherwise both
  // are 0 and every shape looks exactly as before.
  vec2 pulseA = uPulseOn.x > 0.5 ? sonarPulse(localA, 0.0) : vec2(0.0);
  vec2 pulseB = uPulseOn.y > 0.5 ? sonarPulse(localB, 1.0) : vec2(0.0);
  shapeA += uMatrixA[1].xyz * (pulseA.x * uPulseShape.w * uModelRadius);
  shapeB += uMatrixB[1].xyz * (pulseB.x * uPulseShape.w * uModelRadius);
  // Height in each target (-1 its bottom … 1 its top, as seen on screen): the
  // look's colour and thinning
  float heightA = clamp((shapeA.y - uBandA.x) / uBandA.y, -1.0, 1.0);
  float heightB = clamp((shapeB.y - uBandB.x) / uBandB.y, -1.0, 1.0);

  // aScatter is "screen x, screen y, distance". The view gets wider the
  // further away you look, so x/y are scaled by the distance (aScatter.z) and
  // by uFrustum — which JavaScript updates on resize, so the scatter cloud
  // always fills the screen, even after rotating a phone.
  vec3 scatter = uViewOrigin + vec3(
    aScatter.x * aScatter.z * uFrustum.x,
    aScatter.y * aScatter.z * uFrustum.y,
    -aScatter.z
  );
  // Centres of the two targets (the translation part of their matrices)
  vec3 centerA = uMatrixA[3].xyz;
  vec3 centerB = uMatrixB[3].xyz;

  // A smooth random 3D wobble for this particle (organic, not an explosion).
  // Driven by time and progress, so the cloud keeps churning while you scroll.
  // Only computed while a cloud is actually on screen (saves GPU work when
  // the particles rest in a shape).
  vec3 wobble = vec3(0.0);
  bool travelling = uProgress > 0.0 && uProgress < 1.0;
  bool cloudy = uMidMode > 1.5 || uPath > 2.5; // directional cloud or disperse path
  if ((cloudy && travelling) || uScatter > 0.0) {
    vec3 q = localA * uCloudNoiseScale + vec3(0.0, 0.0, uTime * 0.12 + uProgress * 1.5);
    wobble = vec3(snoise(q), snoise(q + vec3(31.4, 0.0, 0.0)), snoise(q + vec3(0.0, 47.2, 0.0)));
  }

  // The in-between stop for this particle:
  //   0 → aMid (custom cluster)   1 → starfield scatter (hand-off)
  //   2 → directional cloud: the old shape swells 1.5–2.5× around its centre
  //       (so it keeps a hint of its form), drifts toward the next model and
  //       churns with noise.
  vec3 mid;
  if (uMidMode < 0.5) {
    mid = aMid;
  } else if (uMidMode < 1.5) {
    mid = scatter;
  } else {
    float swell = mix(uCloudExpand.x, uCloudExpand.y, fract(aRandom * 5281.13));
    mid = centerA + (shapeA - centerA) * swell
        + (centerB - centerA) * uCloudDrift
        + wobble * uCloudNoise;
  }
  float isScatter = step(0.5, uMidMode) * step(uMidMode, 1.5); // starfield look only for mode 1
  float isCloud = step(1.5, uMidMode) * (1.0 - step(2.5, uPath)); // the "arc" path's cloud only

  // ── 2. Travel from A to B ─────────────────────────────────────────
  vec3 pos;
  float towardB;   // 0 = still looks like A, 1 = looks like B (colour, alpha)
  float midness;   // 0 = on a shape, 1 = right at the in-between stop
  float flight;    // 0 at rest, 1 mid-flight (for the sideways swing)
  float dust = 0.0; // disperse path: 0 = formed shape, 1 = fully dissolved dust

  if (uPath > 2.5) {
    // "Disperse" (scroll transitions): the model does NOT morph straight
    // into the next one. Instead, three overlapping things happen:
    //   1. it swells outward from its centre and dissolves into fine dust
    //      spread across the screen (dust: 0 → 1 → 0, peaking mid-way),
    //   2. WHILE it is dust, each particle quietly switches from its spot
    //      on model A to its spot on model B (hidden inside the cloud),
    //   3. the dust contracts and settles into model B.
    // The dust cloud glides from model A's place to model B's place.
    float s = staggered(uProgress);

    // 1. How dissolved? sin() makes a smooth 0 → 1 → 0 bump across the
    //    window; the power keeps the shape intact for longer at both ends
    //    and makes the dust phase a clear "moment" in the middle.
    float bump = sin(PI * smoothstep(uDisperseWindow.x, uDisperseWindow.y, s));
    dust = pow(max(bump, 0.0), uDispersePower);

    // 2. Which model is this particle heading for? (switches while dusty)
    float swap = smoothstep(uSwapWindow.x, uSwapWindow.y, s);
    vec3 center = mix(centerA, centerB, swap);
    vec3 shaped = mix(shapeA, shapeB, swap);

    // Swell: push each particle away from the centre by a random factor,
    // so the silhouette blows apart instead of just getting bigger.
    float rndExpand = fract(aRandom * 5281.13);
    vec3 offset = (shaped - center) * (1.0 + dust * mix(uDisperseExpand.x, uDisperseExpand.y, rndExpand));
    // Keep the dust in a slab facing you: little spread toward/away from
    // the camera, so particles never fly through the lens as big blobs.
    offset.z *= mix(1.0, uDisperseDepth, dust);

    // Extra random scatter sized to the SCREEN at the model's depth
    // (uFrustum × distance = half the screen's width / height there), spread
    // evenly over it (a random point in an ellipse, √ for even density) and
    // centred on the screen — so at full dust the whole screen is filled,
    // like usta.agency, whatever the model's size or where it sits.
    float viewDist = distance(center, cameraPosition);
    vec3 halfView = vec3(uFrustum.x, uFrustum.y, uFrustum.y) * viewDist;
    float ang = fract(aRandom * 412.71) * 6.2831853;
    float reach = sqrt(fract(aRandom * 733.71));
    vec3 spread = vec3(cos(ang) * reach, sin(ang) * reach, (fract(aRandom * 93.17) * 2.0 - 1.0) * uDisperseDepth) * halfView;
    vec3 viewFwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    vec3 screenMid = cameraPosition + viewFwd * dot(center - cameraPosition, viewFwd);
    pos = mix(center, screenMid, dust) + offset
        + spread * uDisperseSpread * dust
        + wobble * uDisperseNoise * dust;

    towardB = swap;
    midness = dust;
    flight = 0.0; // the dust itself is the "flight" — no extra swing
  } else if (uPath < 0.5) {
    // "Legs": leave A │ (hold) │ arrive at B — two separate trips, each
    // eased and staggered, with a stop at the in-between. Used by the
    // loading screen's number changes (stop = the centre cluster).
    float legEnd = uLegSplit - uHold * 0.5;
    float legStart = uLegSplit + uHold * 0.5;
    float leave = staggered(clamp(uProgress / legEnd, 0.0, 1.0));
    float arrive = staggered(clamp((uProgress - legStart) / (1.0 - legStart), 0.0, 1.0));
    float toMid = smoothstep(0.0, 1.0, leave);      // A → in-between
    float toTarget = smoothstep(0.0, 1.0, arrive);  // in-between → B
    pos = mix(mix(shapeA, mid, toMid), shapeB, toTarget);
    towardB = toTarget;
    midness = toMid * (1.0 - toTarget);
    flight = sin(PI * toMid) * (1.0 - toTarget) + sin(PI * toTarget);
  } else if (uPath < 1.5) {
    // "Arc": ONE continuous swoop with no stop. The path is a smooth curve
    // that passes through the in-between point halfway. Used by:
    //   • scroll transitions when config transition.style = 'cloud'
    //     (through the directional cloud) — staggered, so
    //     early particles already build the next model while late ones are
    //     still leaving: the screen is never empty;
    //   • the hero entrance (through the full-screen scatter).
    float s = staggered(uProgress);
    float easeOut = 1.0 - pow(1.0 - s, 3.0);
    float easeInOut = s < 0.5 ? 4.0 * s * s * s : 1.0 - pow(-2.0 * s + 2.0, 3.0) * 0.5;
    // burst profile (fast out, gentle settle, never stopping) or smooth in-out
    float u = mix(mix(easeOut, easeInOut, s), easeInOut, uArcSmooth);
    // Curve control point chosen so the curve passes through the
    // (optionally pushed-further) in-between point at u = 0.5.
    vec3 through = shapeA + (mid - shapeA) * uBurst;
    vec3 control = 2.0 * through - 0.5 * (shapeA + shapeB);
    float iu = 1.0 - u;
    pos = iu * iu * shapeA + 2.0 * iu * u * control + u * u * shapeB;
    towardB = u;
    midness = sin(PI * u);
    flight = 0.5 * midness;
  } else {
    // "Direct": straight from A to B (the dust gathering into the first number).
    float s = staggered(uProgress);
    pos = mix(shapeA, shapeB, s);
    towardB = s;
    midness = 0.0;
    flight = 0.4 * sin(PI * s);
  }

  // Looks like a star only while passing through the starfield scatter.
  float scatterAmount = midness * isScatter;

  // ── 3. Contact outro: the model swells into a soft, churning cloud ──
  float extra = smoothstep(0.0, 1.0, staggered(uScatter));
  vec3 center = mix(centerA, centerB, towardB);
  vec3 outro = center + (pos - center) * mix(1.0, uOutroExpand, fract(aRandom * 977.7)) + wobble * uCloudNoise * 1.3;
  pos = mix(pos, outro, extra);

  // ── 4. Turbulence: curve the flight path so it feels organic ─────
  // The swing only happens mid-air (flight is 0 at both ends).
  // The direction is random per particle.
  vec3 swingDir = normalize(vec3(
    sin(aRandom * 91.7),
    cos(aRandom * 47.3),
    sin(aRandom * 13.1 + 1.7)
  ));
  pos += swingDir * flight * uTurbulence;

  // ── 5. Breathing (loading screen wait) ─────────────────────────────────
  // While a digit waits for loading, it slowly swells and settles so the
  // screen never looks frozen. Each particle is slightly out of phase.
  float breath = sin(uTime * 2.2 + aRandom * 0.9) * uBreath;
  pos += (pos - uBreathCenter) * breath * 0.02;

  // ── 6. Idle drift ─────────────────────────────────────────────────
  // Each particle wobbles on its own little loop. Scattered particles
  // wander a bit further, like floating dust. A calm shape (the painted
  // scenes: the launch already streams, the handshake stands still) wobbles
  // far less — the wobble would blur their thin dotted lines.
  float t = uTime * uDriftSpeed;
  float flowCalm = 1.0 - 0.85 * mix(uCalmA, uCalmB, towardB) * (1.0 - scatterAmount) * (1.0 - dust);
  pos += vec3(
    sin(t + aRandom * 6.2831),
    cos(t * 0.8 + aRandom * 12.566),
    sin(t * 0.6 + aRandom * 25.132)
  ) * uDriftAmp * (1.0 + scatterAmount * 5.0) * flowCalm
    * mix(1.0, max(scatterAmount, dust), uLookOn); // (the look: shapes use its wander instead)

  // ── 7. World position + distance to camera ────────────────────────
  // The target matrices above already placed things in the world, so the
  // Points object's own modelMatrix is normally "no change" — but keeping it
  // here means you can still move/rotate the whole cloud from JavaScript.
  vec3 vPos = (modelMatrix * vec4(pos, 1.0)).xyz;

  // ── 7b. Cursor lens: a magnifying glass over the particles ───────
  // Picture a laser from the camera through the cursor (it passes through
  // uMouse, the point under the cursor on the model's plane). The closer a
  // particle is to that laser, the stronger the lens:
  //   • it is pushed gently TOWARD you and a little OUTWARD — the model
  //     bulges under the cursor, like looking through a magnifying glass;
  //   • its dot grows (see "Size" below), so the area under the cursor
  //     glows with bigger, brighter dots.
  // 1 = waiting dust dot (white), 0 = model dot — the lens skips digits.
  float white = mix(uWhiteA, uWhiteB, towardB);
  vec3 rayDir = normalize(uMouse - cameraPosition);
  vec3 fromCam = vPos - cameraPosition;
  // Sideways arrow from the laser to the particle, measured ACROSS THE
  // SCREEN at the particle's own depth (so the lens is a circle on screen,
  // even near the edges). fwd = the direction the camera looks.
  vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 away = fromCam - rayDir * (dot(fromCam, fwd) / dot(rayDir, fwd));
  // The radius at THIS dot's depth: uLensRadius is measured at the lens
  // point's depth, so a dot nearer the camera (the dust between sections is
  // spread deep) would otherwise see a bigger circle on screen — and be
  // pushed further (2026-11-23, the user: the gaps' dust parted far wider
  // than the shapes do). Now the same circle on screen at every depth.
  float lensR = uLensRadius * max(dot(fromCam, fwd), 1e-3) / max(dot(uMouse - cameraPosition, fwd), 1e-3);
  // 1.0 right under the cursor, smoothly down to 0.0 at the lens radius
  // (uLensFade turns the whole effect on/off softly).
  float lens = (1.0 - smoothstep(0.0, lensR, length(away))) * uLensFade * (1.0 - white);
  // Direction: outward from the cursor plus a "lift" toward the camera.
  // Near the centre it points mostly at you, near the edge mostly outward.
  vec3 lensDir = normalize(away - rayDir * max(uLensLift, 1e-3) * lensR);
  // How far: a share of the radius — (1 + uLensDustPush) × that while the
  // particles are dust between two models (dust = 0 on a formed model;
  // config.lens.dustPush is -0.8 since 2026-11-23: barely parts, like usta).
  vPos += lensDir * lens * uLensPush * lensR * (1.0 + uLensDustPush * dust);

  // ── 7c. Cursor wake: a short trail behind a FAST cursor ──────────
  // While the mouse moves fast, MouseLens drops a "stamp" every few frames:
  // the stretch of cursor path since the previous stamp (from → to, points
  // under the cursor + when it passed them). Around that stretch the dots
  // part — the same screen-space "away" as the lens, measured from the
  // nearest point of the path, so mostly outward with a little lift toward
  // you right on it — and the gap heals again within a second, oldest end
  // first, like water closing behind a hand pulled through it. No stamps
  // (a slow or still cursor, touch, reduced motion) = the block is skipped.
  if (uWakeOn > 0.5) {
    vec3 wake = vec3(0.0);
    float reach = uWakeShape.x * lensR;
    float ahead = dot(fromCam, fwd); // this dot's depth
    for (int i = 0; i < 6; i++) {
      if (uWakeAmp[i] <= 0.0) continue;
      // The stretch as two lasers from the camera, cut at this dot's depth:
      // the arrows from each cut point to the dot…
      vec3 dirTo = normalize(uWake[i].xyz - cameraPosition);
      vec3 dirFrom = normalize(uWakeFrom[i].xyz - cameraPosition);
      vec3 sideTo = fromCam - dirTo * (ahead / dot(dirTo, fwd));
      vec3 sideFrom = fromCam - dirFrom * (ahead / dot(dirFrom, fwd));
      // …and from the nearest point between them (k: 0 = from … 1 = to)
      vec3 span = sideFrom - sideTo;
      float k = clamp(dot(sideFrom, span) / max(dot(span, span), 1e-6), 0.0, 1.0);
      vec3 side = mix(sideFrom, sideTo, k);
      // How long ago the cursor passed there: opens in ~70 ms, then eases
      // closed (cubic: most of it heals early, the last bit gently)
      float age = uTime - mix(uWakeFrom[i].w, uWake[i].w, k);
      float heal = 1.0 - clamp(age / uWakeShape.w, 0.0, 1.0);
      float open = uWakeAmp[i] * smoothstep(0.0, 0.07, age) * heal * heal * heal;
      float near = 1.0 - smoothstep(0.0, reach, length(side));
      vec3 ray = normalize(mix(dirFrom, dirTo, k));
      wake += normalize(side - ray * max(uWakeShape.z, 1e-3) * reach) * near * open;
    }
    // overlapping stamps never push further than one stamp at full strength
    float amount = length(wake);
    wake *= min(amount, 1.0) / max(amount, 1e-4);
    vPos += wake * uWakeShape.y * lensR * uLensFade * (1.0 - white);
  }

  float dist = distance(vPos, cameraPosition);

  // `depth` is 1.0 for close particles and 0.0 for far ones.
  // (Same as smoothstep(far, near, dist), written the GLSL-safe way:
  //  smoothstep is undefined when its first edge is bigger than the second.)
  float depth = 1.0 - smoothstep(uFog.x, uFog.y, dist);

  // ── 8. Project to the screen ──────────────────────────────────────
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);

  // ── 9. Size in screen pixels ──────────────────────────────────────
  float rnd2 = fract(aRandom * 43758.5453); // a second random number
  // The waiting dust are plain white dots, kept small (their old look).
  float baseSize = mix(uSize, uWhiteDotSize, white);
  // Per-particle size (aSize) for models; the digits keep a gentle variety.
  float sizeRandom = mix(aSize, 0.77 + rnd2 * 0.46, white);
  // The look's values (A while leaving, B on arrival)
  vec4 L0 = mix(uLookA[0], uLookB[0], towardB); // size, sizeJitter, minSize, softness
  vec4 L1 = mix(uLookA[1], uLookB[1], towardB); // backSize, back, rim, rimPow
  vec4 L2 = mix(uLookA[2], uLookB[2], towardB); // twinkle, twinkleSpeed, dimSpread, gain
  // the look: `size` is the sprite (CSS px) — the dot's visible width is that
  // ÷ lookSprite — and every dot is within ± sizeJitter of it
  float lookSoft = L0.w * uLookOn * (1.0 - step(0.5, white));
  if (uLookOn > 0.0 && white < 0.5) {
    baseSize = L0.x / lookSprite(L0.w);
    sizeRandom = 1.0 + L0.y * (rnd2 * 2.0 - 1.0);
  }
  // Depth (models + dust): real perspective — dots nearer to you than the
  // model's centre are drawn bigger, dots behind it smaller, so the model
  // reads as a 3D volume (especially as the camera swings around it).
  vec3 focusCenter = mix(centerA, centerB, towardB);
  float focusDepth = max(dot(focusCenter - cameraPosition, fwd), 0.1);
  float viewDepth = max(dot(vPos - cameraPosition, fwd), 0.1);
  float perspective = pow(clamp(focusDepth / viewDepth, 0.4, 2.5), uPerspective);
  // Where this dot sits in the model's OWN depth: -1 at its back … +1 at its
  // front (measured along the view against the model's depth, not its width,
  // so a shallow model — the logo, the bubble column — still spans the range).
  float depthR = mix(uDepthRA, uDepthRB, towardB);
  vec3 depthC = mix(uDepthCA, uDepthCB, towardB);
  float front = clamp(dot(vPos - depthC, normalize(cameraPosition - depthC)) / max(depthR, 1e-3), -1.0, 1.0);
  // (none while dust, scattered or waiting: there is no back to a cloud)
  float formed = (1.0 - max(max(white, scatterAmount), dust));
  float depthK = mix(uDepthA, uDepthB, towardB) * formed;
  // back dots smaller, front dots bigger (on top of the camera's own perspective)
  perspective *= mix(1.0, mix(uDepthScale.x, uDepthScale.y, smoothstep(-1.0, 1.0, front)), depthK);
  // the look: dots on the far side a little smaller still (backSize)
  perspective *= mix(1.0, mix(L1.x, 1.0, smoothstep(-1.0, 1.0, front)), depthK * uLookOn);
  // Rim: where the surface turns away from you (its outline), dots are
  // brighter and a little bigger, the faces toward you dimmer — the
  // silhouette reads like a drawn stroke. Needs real surface directions,
  // so pictures (all facing you) use denser sampling at their edges instead.
  vec3 normalW = normalize(mix(mat3(uMatrixA) * aNormalA, mat3(uMatrixB) * aNormalB, towardB) + 1e-5);
  float edgeOn = 1.0 - abs(dot(normalW, normalize(cameraPosition - vPos)));
  float rimF = smoothstep(0.35, 0.95, edgeOn);
  float rimK = mix(uRimA, uRimB, towardB) * formed;
  float rimSize = 1.0 + uRimLook.z * rimK * rimF;
  float rimAlpha = mix(1.0, mix(1.0 - uRimLook.x, 1.0 + uRimLook.y, rimF), rimK);
  // The waiting dust keep their original gentle distance shrink.
  float depthScale = mix(perspective * rimSize, mix(1.0 - uDepthSize, 1.0, depth), white);
  float scatterScale = mix(1.0, uScatterSize, scatterAmount); // starfield-sized while scattered
  float dustScale = mix(1.0, uDisperseSize, dust);             // finer while dissolved
  // Sparkle: every model dot gently pulses in size + brightness, each at its
  // own speed and phase — the cloud looks alive even when nothing moves.
  // (× the shape's own shimmer scale — the logo uses less so its letters stay crisp)
  float sparkle = sin(uTime * uSparkleSpeed * (0.5 + rnd2) + aRandom * 61.0) * (1.0 - white)
                * mix(uSparkleScaleA, uSparkleScaleB, towardB);
  float sparkleScale = 1.0 + uSparkleSize * sparkle * (1.0 - uLookOn);
  // Sonar pulse on a FORMED shape (x = crest, y = still swell) — it fades
  // to nothing on the dust between sections.
  vec2 sonar = mix(pulseA, pulseB, towardB) * (1.0 - dust) * (1.0 - white);
  // min(): never bigger than uMaxSize CSS px (no blobs near the camera);
  // × pixel ratio so it looks the same on retina and normal screens;
  // max(): never below uMinSize device px (sub-pixel dots shimmer badly).
  // + the lens: dots under the cursor grow (by up to uLensSize CSS px)
  // + the sonar crest: dots on it grow (by up to uPulseLook.x CSS px)
  float shapeScale = mix(1.0, mix(uDotScaleA, uDotScaleB, towardB), (1.0 - white) * (1.0 - scatterAmount) * (1.0 - dust));
  float sizePx = min(baseSize * sizeRandom * shapeScale * depthScale * scatterScale * dustScale * sparkleScale + lens * uLensSize + sonar.x * uPulseLook.x, uMaxSize) * uPixelRatio;
  // (waiting-dust dots keep their original size: no floor for them)
  float core = mix(max(sizePx, uMinSize), sizePx, white);
  // the look: its own floor (minSize, CSS px); a dot under one device pixel
  // is drawn one pixel wide and dimmed instead, like on the sphere
  float subPixel = 1.0;
  // The cursor lens and the sonar crest make a dot BIGGER, not blurrier
  // (usta.agency: the dots under the cursor grow but stay sharp): with the
  // look's soft dots, that growth becomes a flat core in the middle and the
  // dot keeps its own soft edge round it (vGrowPx; see the fragment shader).
  float growPx = 0.0;
  if (uLookOn > 0.0 && white < 0.5) {
    float plainPx = min(baseSize * sizeRandom * shapeScale * depthScale * scatterScale * dustScale * sparkleScale, uMaxSize) * uPixelRatio;
    growPx = max(sizePx - plainPx, 0.0);
    core = max(plainPx, L0.z * uPixelRatio);
    if (core < 1.0) { subPixel = core * core; core = 1.0; }
  }
  // model dots: a bigger sprite, so the soft halo fits round the crisp core
  float grow = 1.0 + uHalo * mix(uHaloA, uHaloB, towardB) * (1.0 - white);
  // the look's soft gaussian dots: a bigger sprite, the dot still `core` wide at half brightness
  if (lookSoft > 0.0) grow = lookSprite(lookSoft);
  gl_PointSize = core * grow + growPx;
  vSize = core;
  vCore = 1.0 / grow;
  vWhite = white;
  vSoft = lookSoft;
  vGrowPx = growPx;
  vSprite = (uLookOn > 0.0 && white < 0.5) ? core * grow + growPx : 0.0;

  // ── 10. Colour + opacity ─────────────────────────────────────────
  // On a model: lit colour (target A while leaving, target B on arrival).
  // The target matrices only rotate + scale evenly, so mat3() turns the
  // stored surface direction into a world direction.
  // (At rest only one of the two is visible, so the other is skipped.)
  // Each target brings its own look (palette or picture colours), so the
  // dust leaving an image shape keeps its colours and takes on the next
  // shape's look as it switches over (towardB — the swap window).
  vec4 litA = uProgress < 1.0 ? shade(normalize(mat3(uMatrixA) * aNormalA), localA, shapeA, uTintA, aColorA, sourceA, heightA, uLookA[2], uLookA[3]) : vec4(0.0);
  vec4 litB = uProgress > 0.0 ? shade(normalize(mat3(uMatrixB) * aNormalB), localB, shapeB, uTintB, aColorB, sourceB, heightB, uLookB[2], uLookB[3]) : vec4(0.0);
  vec4 lit = mix(litA, litB, towardB);
  // While scattered, each dot shows its own palette colour, like a star.
  // (with the look: by their height on the screen, like the sphere)
  vec3 starColour = mix(color, lookColour(aScatter.y, fract(aRandom * 523.71), fract(aRandom * 91.137)), uLookColor);
  vec3 colour = mix(lit.rgb, starColour, scatterAmount);
  float brightness = mix(lit.a, 1.0, scatterAmount);
  // The sonar crest glows paler and brighter (the still swell only brightens)
  colour = mix(colour, uPale, sonar.x * uPulseLook.z);
  brightness *= 1.0 + sonar.x * uPulseLook.y + sonar.y * uPulseLook.w;

  // The waiting dust are plain white dots (with a gentle shimmer).
  float rnd4 = fract(aRandom * 3571.77);
  float shimmer = 0.85 + 0.15 * sin(uTime * (2.0 + rnd2 * 3.0) + aRandom * 50.0);
  colour = mix(colour, vec3(1.0), white);
  brightness = mix(brightness, (0.55 + 0.45 * rnd4) * shimmer, white);
  // Breathing also pulses the brightness a little.
  brightness *= 1.0 + breath * 0.25;

  // Visible or parked? aRank below the visible share → part of the shape.
  // (A parked particle brightens as it travels toward a target where it's visible.)
  // Only the first uParkedRank share of particles shows as parked dust, so the
  // loading screen's dust looks the same whatever PARTICLE_COUNT is.
  float parked = uParkedAlpha * step(aRank, uParkedRank);
  float visA = mix(parked, 1.0, step(aRank, uVisibleA));
  float visB = mix(parked, 1.0, step(aRank, uVisibleB));
  // The extra particles only exist on a shape sampled with them (the hero
  // scene): hidden on every other target, they fade as the dust leaves it.
  if (aRank > 1.0) {
    visA = uExtraA;
    visB = uExtraB;
  }
  float visible = mix(visA, visB, towardB);
  // Spacing: a shape shows only part of its dots (a fixed random pick), so
  // they stand apart like stars; the rest hide (waiting dust keeps them all)
  float share = mix(uShareA, uShareB, towardB);
  float rankVisible = visible; // (before spacing: the hero's extra dots etc. still follow their own rule)
  visible *= mix(step(fract(aRandom * 7919.37), share), 1.0, white);
  // …while dust, EXACTLY uDustShare of all the dots show (2026-11-23, the
  // user, measured against usta.agency: mid-transition its screen holds a
  // few thousand dots; ours showed every dot, 20–30 thousand). The pick uses
  // the same random number as the spacing above, so with uDustShare below a
  // shape's share the dust is a subset of the shape's own dots: the rest
  // fade out as it disperses and back in as the next one forms. (The hero
  // scene's extra dots are in the pick too; they sit on other dots' spots on
  // every other shape, so they fade out again as the dust settles.)
  float dustRank = aRank > 1.0 ? 1.0 : rankVisible;
  float dustVisible = dustRank * step(fract(aRandom * 7919.37), uDustShare);
  visible = mix(visible, dustVisible, dust * (1.0 - white));
  // The look: fewer dots toward each shape's middle (a fixed random pick per
  // dot, so the same ones stay hidden); dust, scatter and waiting dust keep all
  float bandRnd = fract(aRandom * 1543.71);
  float keepA = step(bandRnd, lookKeep(heightA, uLookA[4], uLookA[3].w * uBandA.z));
  float keepB = step(bandRnd, lookKeep(heightB, uLookB[4], uLookB[3].w * uBandB.z));
  visible *= mix(mix(keepA, keepB, towardB), 1.0, max(max(white, scatterAmount), dust));

  // Target opacity (e.g. the faint big planet), full while in the starfield.
  float shapeAlpha = mix(mix(uAlphaA, uAlphaB, towardB), 1.0, midness * isScatter);
  // The directional cloud stays clearly visible (never fades into the stars),
  // and so does the contact outro cloud.
  shapeAlpha *= mix(1.0, uCloudAlpha, midness * isCloud);
  shapeAlpha *= mix(1.0, uOutroAlpha, extra);

  // Bigger dots are brighter (usta.agency): a few big bright dots among many
  // small faint ones.
  float bigness = clamp((aSize / uScaleTop - 1.0 / 3.0) * 1.5, 0.0, 1.0);
  // (the look: brightness comes from its own spread instead — dimSpread)
  shapeAlpha *= mix(1.0, mix(uBigAlpha, 1.0, bigness), (1.0 - white) * (1.0 - uLookOn));

  // While scattered, twinkle like the background stars.
  float pulse = 0.5 + 0.5 * sin(uTime * (0.6 + rnd2 * 1.8) + aRandom * 100.0);
  float twinkle = 1.0 - uTwinkle * pulse * scatterAmount;

  // Disperse path: the dust is dimmer than a formed model.
  shapeAlpha *= mix(1.0, uDisperseAlpha, dust);

  // Depth cue: the half of a model facing away from you is dimmer, so the
  // front surface reads crisp and 3D instead of a flat, see-through mass.
  // front = -1 at the model's back … +1 at its front (relative to its size).
  // (a matrix column's length = that layout's scale)
  // (front: see the size step — the model's own depth, -1 back … +1 front)
  // (the look: the far side at the section's own `back` brightness)
  float backDim = mix(uBackDim, 1.0 - L1.y, uLookOn);
  float depthCue = mix(1.0, mix(1.0 - backDim, 1.0, smoothstep(-1.0, 0.6, front)), depthK) * rimAlpha;

  // Sparkle brightness (same rhythm as the size pulse above)
  float sparkleAlpha = 1.0 + uSparkleAlpha * sparkle;
  // The look: the sphere's brightness flicker instead (× the shape's shimmer
  // scale, so the logo's letters stay calmer), and its edge-on rim
  if (uLookOn > 0.0) {
    float k = L2.x * mix(uSparkleScaleA, uSparkleScaleB, towardB) * (1.0 - white);
    sparkleAlpha = mix(sparkleAlpha, lookTwinkle(k, L2.y, rnd2, aRandom * 18.85), uLookOn);
    depthCue *= 1.0 + L1.z * pow(edgeOn, L1.w) * formed * uLookOn;
  }

  vColor = colour;
  // Depth fade is the main "fog": far particles dissolve into the dark.
  vAlpha = mix(uAlpha, uWhiteAlpha, white) * depth * shapeAlpha * visible * mix(1.0, uScatterAlpha, scatterAmount) * twinkle * brightness * depthCue * sparkleAlpha
    * mix(mix(flowFadeA, flowFadeB, towardB), 1.0, scatterAmount) * subPixel;
}
