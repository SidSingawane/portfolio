// ═══════════════════════════════════════════════════════════════════
//  AMBIENT PARTICLES FRAGMENT SHADER
//  Runs for every pixel inside each dot's square sprite and turns it into
//  the same crisp, round dot as the model particles.
// ═══════════════════════════════════════════════════════════════════

uniform float uEdge;  // px of anti-aliased rim (1 = crisp)
varying float vSoft; // the loading sphere's soft gaussian dots: their softness (0 = crisp discs)
varying float vGrowPx; // device px the cursor lens adds to the dot
varying float vSprite; // the sprite's size in device px

varying vec3 vColor;  // dot colour, from the vertex shader
varying float vAlpha; // dot opacity (already faded by distance + pulse)
varying float vSize;  // dot size on screen in device pixels

void main() {
  // d = distance from the dot's centre: 0 in the middle, 1 at the rim
  float d = distance(gl_PointCoord, vec2(0.5)) * 2.0;
  // Solid inside, only the last ~1 pixel at the rim blended (anti-aliasing)
  float insidePx = (1.0 - d) * vSize * 0.5;
  float strength = clamp((insidePx + 0.5) / uEdge, 0.0, 1.0);
  // The sphere's look: a small gaussian point (the sprite was grown to fit it)
  // (growth under the cursor is a flat core: bigger, never blurrier)
  if (vSoft > 0.0) {
    float beyond = max(d * vSprite * 0.5 - vGrowPx * 0.5, 0.0) / max(vSize * 0.5, 0.25);
    strength = exp(-0.6931 * beyond * beyond);
  } else if (vGrowPx > 0.0) {
    // a sharp disc (softness 0), grown by the cursor lens
    strength = clamp(((vSize + vGrowPx) * 0.5 - d * vSprite * 0.5 + 0.5) / uEdge, 0.0, 1.0);
  }

  // Skip the invisible corners of the square (saves GPU work).
  if (strength < 0.01) discard;

  gl_FragColor = vec4(vColor, strength * vAlpha);
}
