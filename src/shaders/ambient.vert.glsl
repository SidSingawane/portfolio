// ═══════════════════════════════════════════════════════════════════
//  AMBIENT PARTICLES VERTEX SHADER
//  The loose dots floating all around the scene — not part of any model
//  (like the reference). Runs once per dot, every frame: decides where it
//  is (with its own little wobble), how big and how bright it looks.
// ═══════════════════════════════════════════════════════════════════

// ── Uniforms: one value shared by all dots, sent from JavaScript ──
uniform float uTime;          // seconds since the page started
uniform float uPixelRatio;    // 1 on normal screens, 2 on retina
uniform float uSize;          // base dot size in CSS pixels (at the models' distance)
uniform float uMaxSize;       // never bigger than this (CSS px) — dots right by the lens stay dots
uniform float uMinSize;       // never smaller than this (DEVICE px) — far specks stay visible
uniform float uRefDepth;      // the models' usual distance: dots there are drawn at uSize
uniform float uAlpha;         // overall brightness
uniform float uWobble;        // how far each dot wobbles on its own loop (world units)
uniform float uTwinkle;       // 0 = steady, 1 = strong size + brightness pulse
uniform vec2  uFog;           // dots fade out between these distances (far)
uniform float uNearFade;      // …and fade out when closer than this (no blobs on the lens)

// Cursor lens — the SAME values as the models' lens (shared from JavaScript)
uniform vec3  uMouse;
uniform float uLensRadius;
uniform float uLensPush;
uniform float uLensLift;
uniform float uLensSize;
uniform float uLensFade;

// ── Attributes: one value per dot ──
// `position` is declared by Three.js: the dot's resting spot in the cloud.
attribute vec3 color;         // palette colour (orange / blue / near-white)
attribute float aRandom;      // a random number 0..1, unique per dot
attribute float aSize;        // size multiplier (a few dots are bigger)

// ── Varyings: handed to the fragment shader ──
varying vec3 vColor;
varying float vAlpha;
varying float vSize;          // dot size in device px (for the crisp edge)

// The loading sphere's look (config.dotLook): colour by height, twinkle, soft dots
#include ./dotLook.glsl
uniform float uLookRadius;    // the cloud's height scale for the look's colours (world units)
uniform vec4  uLook[5];       // the ambient dots' own look values (config.ambient.look; packing in dotLook.glsl)
varying float vSoft;          // gaussian softness (0 = the old crisp disc)
varying float vGrowPx;        // device px the cursor lens adds (a flat core: the dot grows but stays sharp)
varying float vSprite;        // the sprite's size in device px

void main() {
  // A few more random numbers from the one we have
  float rnd1 = fract(aRandom * 12.9898);
  float rnd2 = fract(aRandom * 78.233);
  float rnd3 = fract(aRandom * 43758.5453);

  // ── 1. Wobble: each dot drifts on its own small loop ─────────────
  // Different speed + phase per dot, so the cloud gently "breathes" even
  // when nothing else moves.
  float speed = 0.35 + rnd1 * 0.9;
  vec3 local = position + vec3(
    sin(uTime * speed + aRandom * 61.0),
    cos(uTime * speed * 0.87 + aRandom * 37.0),
    sin(uTime * speed * 0.63 + aRandom * 21.0) * 0.5
  ) * uWobble * (0.3 + 0.7 * rnd2);
  // The whole cloud turns with the page scroll (modelMatrix, set in JS)
  vec3 vPos = (modelMatrix * vec4(local, 1.0)).xyz;

  // ── 2. Cursor lens: dots near the cursor bulge toward you + grow ──
  // (exactly like the model particles — see particles.vert.glsl, 7b)
  vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]); // where the camera looks
  vec3 rayDir = normalize(uMouse - cameraPosition);
  vec3 fromCam = vPos - cameraPosition;
  vec3 away = fromCam - rayDir * (dot(fromCam, fwd) / dot(rayDir, fwd));
  // (the radius at this dot's own depth: the same circle on screen however
  //  near or far the dot is)
  float lensR = uLensRadius * max(dot(fromCam, fwd), 1e-3) / max(dot(uMouse - cameraPosition, fwd), 1e-3);
  float lens = (1.0 - smoothstep(0.0, lensR, length(away))) * uLensFade;
  vec3 lensDir = normalize(away - rayDir * max(uLensLift, 1e-3) * lensR);
  vPos += lensDir * lens * uLensPush * lensR;

  // ── 3. Depth: how far in front of the camera is this dot? ────────
  float viewDepth = max(dot(vPos - cameraPosition, fwd), 0.1);
  float fog = 1.0 - smoothstep(uFog.x, uFog.y, viewDepth);      // far → fades
  float nearFade = smoothstep(uNearFade * 0.5, uNearFade, viewDepth); // very close → fades

  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);

  // ── 4. Size: real perspective (near = bigger) + pulse + lens ──────
  float perspective = clamp(uRefDepth / viewDepth, 0.4, 2.5); // same range as the model dots
  float pulse = sin(uTime * (0.8 + rnd3 * 2.2) + aRandom * 91.0); // -1..1, own rhythm
  float sizeCss = uSize * aSize * perspective * (1.0 + uTwinkle * 0.35 * pulse * (1.0 - uLookOn)) + lens * uLensSize;
  float sizePx = max(min(sizeCss, uMaxSize) * uPixelRatio, uMinSize);
  // The look: `size` is the sprite (CSS px; the dot's visible width is that ÷
  // lookSprite) within ± sizeJitter, its own floor (minSize, CSS px), and a
  // dot under one device pixel is drawn one pixel wide and dimmed instead
  float soft = uLook[0].w * uLookOn;
  float subPixel = 1.0;
  float growPx = 0.0;
  if (uLookOn > 0.0) {
    float css = uLook[0].x / lookSprite(uLook[0].w) * (1.0 + uLook[0].y * (rnd2 * 2.0 - 1.0)) * perspective;
    sizePx = max(min(css, uMaxSize) * uPixelRatio, uLook[0].z * uPixelRatio);
    if (sizePx < 1.0) { subPixel = sizePx * sizePx; sizePx = 1.0; }
    // the cursor lens makes a dot bigger, not blurrier (a flat core, its soft edge kept)
    growPx = lens * uLensSize * uPixelRatio;
  }
  vSize = sizePx;
  vSoft = soft;
  vGrowPx = growPx;
  // gaussian dots need a bigger sprite (the dot stays sizePx wide at half brightness)
  gl_PointSize = sizePx * lookSprite(soft) + growPx;
  vSprite = gl_PointSize;

  // ── 5. Colour + brightness ───────────────────────────────────────
  vColor = color;
  vAlpha = uAlpha * (0.35 + 0.65 * rnd2) * fog * nearFade * (1.0 + uTwinkle * 0.4 * pulse);
  // The look: the sphere's flicker and brightness spread instead of the
  // pulse, and (if uLookColor) blue above the cloud's middle, orange below
  // it (by height in the world, so it lines up with the models')
  if (uLookOn > 0.0) {
    float height = clamp((vPos.y - modelMatrix[3].y) / uLookRadius, -1.0, 1.0);
    vColor = mix(color, lookColour(height, rnd1, rnd3), uLookColor);
    float look = uAlpha * lookOwn(rnd2, uLook[2].z) * fog * nearFade * subPixel
               * lookTwinkle(uLook[2].x * min(uTwinkle, 1.0), uLook[2].y, rnd3, aRandom * 18.85) * uLook[2].w;
    vAlpha = mix(vAlpha, look, uLookOn);
  }
}
