/**
 * The site's blue scale (2026-11-23, the user: blue #2875C8 and white, with
 * the blues next to them, on the loader and every screen). Every particle
 * visual reads its colours from here — the section particles and their
 * stars (config.palette / shading), the background glow (depthLight), the
 * loader's warp stars and ring (warpField.js, revealGL.js) and the hero's
 * rocket (HeroRocket.js) — so they can never drift apart.
 *
 * Plain module, no imports: the loader's on-demand chunk pulls it in cheaply.
 */
export const BLUES = {
  white: '#F2F7FD', // white, a breath of blue
  pale: '#A9CCF3', // pale blue: highlights, glow cores
  light: '#7FB0E8', // light blue, next to the main one
  main: '#2875C8', // THE blue
  deep: '#163E6E', // navy: where the glow fades into black
}

/** A hex colour as [r, g, b] in 0..1 (its own sRGB values, for shaders that output them untouched). */
export function rgb01(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** A hex colour as "r,g,b" (0..255), for canvas rgba() strings. */
export function rgb255(hex) {
  const n = parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`
}

/**
 * The same, in LINEAR light — for a renderer that converts its output to
 * sRGB at the end (the loader's ring: three.js + postprocessing), so the
 * colour on screen is exactly the hex.
 */
export function glslVec3Linear(hex) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  return `vec3(${rgb01(hex).map((v) => lin(v).toFixed(5)).join(', ')})`
}

/** A hex colour as a GLSL vec3 literal, e.g. "vec3(0.157, 0.459, 0.784)". */
export function glslVec3(hex) {
  return `vec3(${rgb01(hex).map((v) => v.toFixed(4)).join(', ')})`
}
