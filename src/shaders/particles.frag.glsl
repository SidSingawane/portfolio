// ═══════════════════════════════════════════════════════════════════
//  PARTICLE FRAGMENT SHADER
//  Runs once for every PIXEL inside each particle's square sprite.
//  Its job: decide the colour + transparency of that pixel.
// ═══════════════════════════════════════════════════════════════════

uniform float uEdge;  // edge softness in screen pixels (1 = crisp, anti-aliased)
uniform float uGlowAlpha; // model dots: the halo's brightness at the core's edge
uniform float uWhiteCore; // waiting-dust dots: solid core share before their soft fade (0.55)

varying vec3 vColor;  // colour from the vertex shader
varying float vAlpha; // opacity from the vertex shader (already depth-faded)
varying float vSize;  // this dot's CORE size on screen, in real (device) pixels
varying float vCore;  // the core's share of the sprite (model dots carry a halo round it)
varying float vWhite; // 1 = waiting-dust dot, 0 = model dot
varying float vSoft;  // the loading sphere's soft gaussian dots: their softness (0 = crisp discs)
varying float vGrowPx; // device px the cursor lens / sonar crest add to the dot
varying float vSprite; // the sprite's size in device px

void main() {
  // gl_PointCoord goes from (0,0) to (1,1) across the square sprite.
  // d = distance from the centre: 0.0 in the middle, 1.0 at the rim.
  float d = distance(gl_PointCoord, vec2(0.5)) * 2.0;

  // CRISP round dot (models): fully solid inside, and only the last ~1
  // screen pixel at the rim is blended (anti-aliasing) — a sharp pin-point,
  // not a soft glow. (1.0 - d) * vSize * 0.5 = how many pixels this pixel
  // sits inside the rim; the blend band (uEdge px wide) ends at the rim.
  float dc = d / vCore; // distance in core radii
  float insidePx = (1.0 - dc) * vSize * 0.5;
  float crisp = clamp((insidePx + 0.5) / uEdge, 0.0, 1.0);
  // …and a faint soft halo round it, fading out to the sprite's rim, so the
  // dots glow like stars instead of reading as flat pin-points
  float halo = 1.0 - smoothstep(vCore, 1.0, d);
  crisp = max(crisp, halo * halo * uGlowAlpha);
  // The sphere's look: a small gaussian point instead (the sprite was grown
  // so it is still the dot's size wide at half brightness)
  // Growth under the cursor (vGrowPx) is a flat core: the dot gets bigger
  // but its edge stays as soft as a resting dot's — never a blurry blob.
  // (vSprite > 0: a dot with the look; 0 = the old path above)
  if (vSprite > 0.0) {
    float rPx = d * vSprite * 0.5;                // distance from the centre, device px
    if (vSoft > 0.0) {
      float halfW = max(vSize * 0.5, 0.25);        // the resting dot's half-width (at half brightness)
      float beyond = max(rPx - vGrowPx * 0.5, 0.0) / halfW;
      crisp = exp(-0.6931 * beyond * beyond);
    } else {
      // softness 0: a sharp disc like usta.agency's — solid, ~1 device px of
      // anti-aliasing at its rim, growing (never blurring) under the cursor
      crisp = clamp(((vSize + vGrowPx) * 0.5 - rPx + 0.5) / uEdge, 0.0, 1.0);
    }
  }

  // The waiting dust keep their original look: a solid core, then a soft
  // fade to the rim.
  float soft = 1.0 - smoothstep(uWhiteCore, 1.0, d);
  float strength = mix(crisp, soft, vWhite);

  // Skip the invisible corners of the square entirely (saves GPU work).
  if (strength < 0.01) discard;

  // Additive blending (set in JS) means overlapping dots add up to glow.
  gl_FragColor = vec4(vColor, strength * vAlpha);
}
