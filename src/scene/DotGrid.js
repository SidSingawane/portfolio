import * as THREE from 'three'
import gsap from 'gsap'
import vertexShader from '../shaders/dotgrid.vert.glsl'
import fragmentShader from '../shaders/dotgrid.frag.glsl'
import { config } from '../config.js'
import { BLUES } from '../theme/blues.js'

/**
 * Light that fades with depth — the faint glow the dot grid draws under its
 * dots (see dotgrid.frag.glsl). Any of these can be overridden with an
 * optional `config.depthLight` block; whatever it leaves out comes from here.
 *
 * depth runs from 0 (at the surface) to 1 (the abyss). The home page feeds it
 * from the scroll (hero → contact); other pages can set a fixed value.
 */
export const DEPTH_LIGHT_DEFAULTS = {
  enabled: true,
  depth: 0, // where the light starts until setDepth() is called (0 = the surface)
  // The water's colours from the surface down (sRGB hex, 2 or more). They're
  // blended in Oklab, so every step between them darkens evenly — no muddy middles.
  stops: [BLUES.pale, BLUES.main, BLUES.deep, '#000000'], // pale blue → #2875C8 → navy → black (src/theme/blues.js)
  // The depth by which the light has walked all the way down the stops to
  // black (0.85: black from about Soundings on — the particles are the only light).
  darkAt: 0.85,
  // Brightest the glow gets: its strongest channel at the top centre, at the
  // surface, as a share of white (0.08 ≈ 20/255). Keep it tiny: it should be
  // felt more than seen, and never change how the text reads.
  peak: 0.08,
  // How far down the screen the light reaches, in screen heights, at the
  // surface → in the abyss (it shortens as you dive)…
  reach: [0.85, 0.3],
  // …and its half-width, also in screen heights (it narrows too).
  width: [1.3, 0.6],
  // How much further down the stops the colour is where the light fades out
  // than at the top edge: it turns teal, then navy, before it disappears.
  tailShift: 0.35,
  dotLift: 0.35, // dots right under the brightest light are up to this much brighter (×)
  grain: 0.15, // faint still grain, as a share of the light's own brightness
  ease: 0.8, // seconds to settle on a new depth (frame-rate independent)
}

/**
 * The very fine dot background: a faint grid of tiny dots glued to the
 * screen, behind the stars and particles. Each dot's brightness is random
 * and re-rolls `flickerFps` times a second (config.dotGrid).
 *
 * The same pass draws the depth light under the dots (DEPTH_LIGHT_DEFAULTS),
 * so the dive gets darker without a second full-screen layer.
 *
 * Drawn as one full-screen triangle with depth testing off and the lowest
 * render order, so it is always the first (bottom) layer.
 */
export class DotGrid {
  constructor() {
    const g = config.dotGrid
    this.enabled = g.enabled
    this.light = { ...DEPTH_LIGHT_DEFAULTS, ...config.depthLight }
    // A config slip must never poison the dots (a NaN uniform blanks the whole
    // grid): one number for reach / width means "the same at every depth"…
    const L = this.light
    if (!Array.isArray(L.reach)) L.reach = [L.reach, L.reach]
    if (!Array.isArray(L.width)) L.width = [L.width, L.width]
    // …and a single colour simply fades to black.
    if (L.stops.length < 2) L.stops = [L.stops[0] || '#000000', '#000000']

    // The colour stops in Oklab, worked out once (3 numbers per stop).
    const stops = this.light.stops
    this._stops = new Float32Array(stops.length * 3)
    for (let i = 0; i < stops.length; i++) hexToOklab(stops[i], this._stops, i * 3)
    // The surface colour's strongest channel (the dot lift is scaled against it)
    this._surfaceMax = rampColour(this._stops, 0, _scratch) || 1

    // Depth: where it's heading (setDepth) and where it is now (eased in update)
    this._depthTarget = clamp01(this.light.depth)
    this.depth = this._depthTarget
    this._appliedDepth = -1 // forces the first _applyDepth

    // One triangle bigger than the screen (clip space: -1 … 3) covers it all.
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      // The shader writes colour already multiplied by its opacity (the light
      // is coloured, the dots are white — see the end of the fragment shader).
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPitch: { value: 6 },
        uDotSize: { value: g.dotSize },
        uBrightness: { value: g.brightness },
        uSeed: { value: 0 },
        uFlicker: { value: g.flicker },
        uVignette: { value: g.vignette },
        uIntro: { value: 0 }, // faded in by show()
        uResolution: { value: new THREE.Vector2(1, 1) },
        // depth light (set from the depth in _applyDepth)
        uGlowOn: { value: 0 },
        uGlowTop: { value: new THREE.Vector3() },
        uGlowTail: { value: new THREE.Vector3() },
        uGlowSize: { value: new THREE.Vector2(1, 1) },
        uGlowLift: { value: 0 },
        uGrain: { value: this.light.grain },
      },
    })
    this._applyDepth(this.depth)

    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false // it's already in screen space
    this.mesh.renderOrder = -1 // bottom layer: before stars (0) and particles (1)
    this.mesh.visible = false // drawn once show() starts the fade-in (see update)
  }

  /** Fade the grid in (called when the hero appears). */
  show(duration = config.dotGrid.fadeIn) {
    gsap.to(this.material.uniforms.uIntro, { value: 1, duration, ease: 'power1.inOut' })
  }

  /**
   * How deep we are: 0 = at the surface (a faint ice-blue light from the top
   * edge) … 1 = the abyss (black: the particles are the only light). Safe to
   * call every frame. The light eases there over `ease` seconds — except
   * with `immediate`, or while the grid is still hidden (nothing to see yet).
   */
  setDepth(value, immediate = false) {
    this._depthTarget = clamp01(value)
    if (immediate || this.material.uniforms.uIntro.value <= 0) this.depth = this._depthTarget
  }

  resize(sizes) {
    const g = config.dotGrid
    const u = this.material.uniforms
    u.uResolution.value.set(sizes.width * sizes.pixelRatio, sizes.height * sizes.pixelRatio)
    // Pitch in DEVICE pixels: the CSS pitch × pixel ratio, but never so fine
    // that it turns into moiré on a normal (non-retina) screen.
    u.uPitch.value = Math.max(g.pitch * sizes.pixelRatio, g.minPitch)
  }

  update(elapsed, delta = 0) {
    const g = config.dotGrid
    // Don't draw at all until it starts fading in (no GPU work during the loading screen)
    this.mesh.visible = this.enabled && this.material.uniforms.uIntro.value > 0
    // A new random pattern `flickerFps` times a second. (The shader turns
    // the seed into a small offset, so the pattern never turns blocky.)
    this.material.uniforms.uSeed.value = Math.floor(elapsed * g.flickerFps) % 997

    // Ease the depth toward its target. 1 - e^(-dt/τ) gives the same glide at
    // 60 and 120 fps (a fixed lerp factor would run twice as fast at 120);
    // τ = ease / 3 means it's ~95% of the way there after `ease` seconds.
    const ease = this.light.ease
    const k = ease > 0 ? 1 - Math.exp((-delta * 3) / ease) : 1
    let depth = this.depth + (this._depthTarget - this.depth) * k
    if (Math.abs(this._depthTarget - depth) < 1e-4) depth = this._depthTarget
    this.depth = depth
    // Only re-work the colours when the depth actually moved (most frames it doesn't).
    if (Math.abs(depth - this._appliedDepth) > 1e-5) this._applyDepth(depth)
  }

  /** Turn a depth (0..1) into the light's colours and size (no allocations). */
  _applyDepth(depth) {
    this._appliedDepth = depth
    const L = this.light
    const u = this.material.uniforms
    // The top edge's colour walks down the stops as you dive; where the light
    // fades out it's already `tailShift` further down (deeper, darker).
    const t = L.darkAt > 0 ? depth / L.darkAt : 1
    const topMax = rampColour(this._stops, t, u.uGlowTop.value)
    rampColour(this._stops, t + L.tailShift, u.uGlowTail.value)
    u.uGlowTop.value.multiplyScalar(L.peak)
    u.uGlowTail.value.multiplyScalar(L.peak)
    // Shorter and narrower with depth
    u.uGlowSize.value.set(lerp(L.width[0], L.width[1], depth), lerp(L.reach[0], L.reach[1], depth))
    // Nothing visible left (under half an 8-bit step): skip the light entirely.
    const on = L.enabled && topMax * L.peak > 0.5 / 255
    u.uGlowOn.value = on ? 1 : 0
    // The dots catch the light in proportion to how bright it still is here
    // compared with the surface (so the lift fades out with the light). Off →
    // exactly 0, so even a bad colour (NaN) can't reach the dots' brightness.
    u.uGlowLift.value = on ? L.dotLift * (topMax / this._surfaceMax) : 0
  }

  dispose() {
    gsap.killTweensOf(this.material.uniforms.uIntro)
    this.geometry.dispose()
    this.material.dispose()
    this.mesh.removeFromParent()
  }
}

// ── Colour helpers (Oklab: https://bottosson.github.io/posts/oklab/) ──

const _scratch = new THREE.Vector3()
// (NaN / null / junk → 0, Infinity → 1, numeric strings are read as numbers)
const clamp01 = (v) => (v >= 1 ? 1 : v > 0 ? +v : 0)
const lerp = (a, b, t) => a + (b - a) * t
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)

/** '#rrggbb' → Oklab, written into out[o], out[o + 1], out[o + 2]. */
function hexToOklab(hex, out, o) {
  const n = parseInt(hex.replace('#', ''), 16)
  const r = toLinear(((n >> 16) & 255) / 255)
  const g = toLinear(((n >> 8) & 255) / 255)
  const b = toLinear((n & 255) / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
}

/**
 * The colour at `t` (0..1) along the Oklab stops, as sRGB (0..1) written
 * into `out` (a Vector3). Returns its strongest channel.
 */
function rampColour(stops, t, out) {
  const last = stops.length / 3 - 1
  const seg = clamp01(t) * last
  const i = Math.min(Math.floor(seg), last - 1)
  const f = seg - i
  const a = i * 3
  const b = a + 3
  const L = lerp(stops[a], stops[b], f)
  const A = lerp(stops[a + 1], stops[b + 1], f)
  const B = lerp(stops[a + 2], stops[b + 2], f)
  // Oklab → linear sRGB → display sRGB
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  out.set(
    toSrgb(clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    toSrgb(clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    toSrgb(clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707650961 * s)),
  )
  return Math.max(out.x, out.y, out.z)
}
