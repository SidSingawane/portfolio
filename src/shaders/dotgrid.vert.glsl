// ═══════════════════════════════════════════════════════════════════
//  DOT GRID VERTEX SHADER
//  The background dot grid is drawn on ONE big triangle that covers the
//  whole screen. Its corners are already given in "screen space"
//  (-1 = left/bottom edge, +1 = right/top edge), so there's no camera
//  maths here: the grid is glued to the screen and never moves or scrolls.
// ═══════════════════════════════════════════════════════════════════

void main() {
  // z = 0, w = 1: flat on the screen. The triangle is bigger than the
  // screen (corners at -1 and 3) so it covers every pixel with one shape.
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
