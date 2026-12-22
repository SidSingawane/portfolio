import * as THREE from 'three'
import gsap from 'gsap'
import vertexShader from '../shaders/particles.vert.glsl'
import fragmentShader from '../shaders/particles.frag.glsl'
import { config, prefersReducedMotion } from '../config.js'
import { fillPaletteColors } from './palette.js'
import { frustumScale } from './sampling.js'
import { FACING_NORMALS } from './targets.js'
import { lookUniforms, makeLook, lookArray, packLook } from './dotLook.js'

/** A shape's placement in the world. GSAP animates these numbers on scroll. */
export const createLayout = (overrides = {}) => ({
  x: 0, y: 0, z: 0, // position
  rx: 0, ry: 0, rz: 0, // tilt (radians). Spin happens around the shape's own Y axis
  scale: 1,
  alpha: 1,
  spin: 0.1, // idle spin speed, radians / second
  sparkle: 1, // this shape's shimmer × (1 = like every model)
  dotSize: 1, // this shape's dots × (1 = like every model)
  halo: 1, // this shape's dot halo × (0 = crisp dots only, for small models with fine detail)
  share: null, // the share of the dots this shape shows (null = config.particles.share; the rest stay hidden)
  tint: 0, // this shape's purple tint share (0 = palette only)
  flow: 0, // this shape's flow, 0..1 (models.<name>.flow — set up by setFlow)
  calm: 0, // 0..1: how much of the idle wobble this shape gives up (1 = thin painted lines stay crisp)
  depth: 1, // depth-cue strength: back dots smaller + dimmer, front bigger + brighter (0 = off)
  rim: 0, // outline strength: dots where the surface turns away brighter, faces dimmer (0 = off)
  look: null, // this shape's dotLook values (config.LOOK_VALUES + sections.<id>.look; null = the page-wide values)
  // Shapes sampled from a picture (particles/imageShape.js) carry their own
  // colours: 1 = show them, 0 = palette shading like every model (between =
  // a blend; GSAP can animate it). Left undefined it means 1 for a shape
  // with colours; shapes without colours always use the palette.
  source: undefined,
  ...overrides,
})

// Re-used scratch objects — nothing is allocated inside update().
const _pos = new THREE.Vector3()
const _scale = new THREE.Vector3()
const _euler = new THREE.Euler(0, 0, 0, 'ZXY') // spin on own Y first, then tilt
const _quat = new THREE.Quaternion()

/** Hex colour → plain sRGB numbers (0..1), the way the shaders expect them. */
const srgb = (hex) => {
  const c = new THREE.Color(hex)
  const o = c.getRGB(c, THREE.SRGBColorSpace)
  return new THREE.Vector3(o.r, o.g, o.b)
}

const PATHS = { legs: 0, arc: 1, direct: 2, disperse: 3 }
const MIDS = { custom: 0, scatter: 1, cloud: 2 }

/**
 * Sonar pulse look (see pulse()), merged with an optional `config.sonarPulse`
 * block. Distances are shares of the model radius, so 1 = the outer sonar
 * ring whatever the section's scale.
 */
export const PULSE_DEFAULTS = {
  speed: 0.6, // how fast the crest travels outward (radius shares per second: the outer ring in ~1.7 s)
  width: 0.075, // half-width of the bright band at its sharp leading edge (the tail behind it is 2.2× softer)
  life: 2.4, // seconds until a pulse has faded out completely (it fades as it travels)
  lift: 0.03, // how far the crest rises off the rings' plane
  size: 1.2, // CSS px added to the dots on the crest
  brightness: 1.4, // extra brightness on the crest (× 1 + this)
  whiten: 0.35, // how far the crest's colour moves toward the palette's near-white
  // Reduced motion: no travelling ring — one soft brightness swell of the
  // whole shape, with no movement and no size change
  stillLife: 1.6, // seconds the swell lasts (in and out)
  stillBrightness: 0.3, // its peak extra brightness (× 1 + this)
}
const PULSE_SLOTS = 3 // matches uPulse[3] in particles.vert.glsl (the oldest is replaced)

/** How many cursor-wake stamps the shader reads (uWake[6]; MouseLens writes them). */
export const WAKE_STAMPS = 6

/**
 * THE particle cloud — one THREE.Points for the whole site, created once
 * (before the loading screen) and never re-created or resized.
 *
 * It always travels between two "slots":
 *   slot A (`position`)  →  slot B (`aTarget`)   driven by a 0..1 progress
 * A slot holds either a WORLD target (waiting dust, cluster, scatter —
 * already in world space) or a SHAPE (a model, placed by its section layout).
 *
 * Two modes:
 *   'manual' — the loading screen writes targets + animates `manual.progress`
 *   'scroll' — sections drive it: `state.morph` (0 = shape 0, 1 = shape 1 …,
 *              0.5 = scattered between them) and `state.scatter` (outro)
 */
export class ParticleSystem {
  /**
   * @param {object} o
   * @param {number} o.count            the fixed particle count (targets.COUNT)
   * @param {number} [o.total]          how many particles the system holds (≥ count, targets.SCENE_COUNT):
   *                                    the ones past `count` are "extra" — hidden everywhere except on a
   *                                    shape sampled with that many (the hero scene)
   * @param {object[]} o.layouts        one layout (createLayout) per section shape
   * @param {Float32Array} o.scatter    Float32Array(count*3) from createViewVolume()
   * @param {THREE.PerspectiveCamera} o.camera  used to size the scatter cloud to the view
   */
  constructor({ count, total = count, layouts, scatter, camera }) {
    const p = config.particles
    const t = p.transition
    const sh = config.shading
    const pal = config.palette.colors // [warm, cool, near-white]
    this.count = count
    this.total = total
    this.camera = camera
    this.layouts = layouts
    this.shapes = layouts.map(() => null) // { points, normals, colors? } per section, filled by setShape()
    this.extents = layouts.map(() => ({ width: 4, height: 4 })) // each shape's size (local units)
    this._pageLook = makeLook() // the dot look for world targets (dust, scatter): the page-wide values
    this.density = 1 // × every shape's share (a window shrunk to a phone's size shows fewer dots: Choreography.resize)
    this.onShapeChange = null // called after a shape is (re)placed — the choreography refits sizes
    this.state = { morph: 0, scatter: 0 } // scroll mode inputs
    this.manual = { progress: 0 } // manual mode input (tweened by the loading screen)
    this.mode = 'manual'
    this._pairA = -1
    this._pairB = -1
    // What each slot currently holds: { shape: index } or { shape: -1 } (world target)
    this.slots = { A: { shape: -1 }, B: { shape: -1 } }
    this._replaceTweens = { A: null, B: null }
    // During a replacement morph: did the shape being replaced carry its own
    // colours? (its look fades out via uPrevSourceA/B)
    this._prevColors = { A: false, B: false }

    const colors = new Float32Array(total * 3)
    const randoms = new Float32Array(total)
    const ranks = new Float32Array(total)
    const dotSizes = new Float32Array(total)
    const lerp = (a, b, t) => a + (b - a) * t
    for (let i = 0; i < total; i++) {
      randoms[i] = Math.random()
      // Per-particle size (usta.agency): max(1/3, s) × scaleTop; the shader
      // makes the bigger dots the brighter ones (config.particles.dimAlpha)
      dotSizes[i] = Math.max(1 / 3, Math.random()) * p.scaleTop
      // Fixed order: particle i is "visible" when its rank is below the
      // visible share (so the first N particles form the waiting dust).
      // Relative to `count`: the extra particles rank above 1, so no visible
      // share ever includes them — only a shape that brings them does (uExtraA/B).
      ranks[i] = (i + 0.5) / count
    }
    fillPaletteColors(colors, total)

    const vec3Attr = () => new THREE.BufferAttribute(new Float32Array(total * 3), 3)
    this.attrs = {
      A: vec3Attr(), // `position` — target A
      B: vec3Attr(), // `aTarget`  — target B
      normalA: vec3Attr(),
      normalB: vec3Attr(),
      prevA: vec3Attr(), // old shape A during a replacement morph
      prevB: vec3Attr(),
      mid: vec3Attr(), // custom in-between (custom cluster)
      // Each slot's own per-particle colours (sRGB 0..1). Only image shapes
      // have them; for every other shape the buffer is left as it is and
      // never read (that slot's uSource is 0).
      colorA: vec3Attr(),
      colorB: vec3Attr(),
    }

    // All buffers are created ONCE here at their final size. Everything
    // afterwards only writes new numbers into them (array.set + needsUpdate).
    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', this.attrs.A)
    this.geometry.setAttribute('aTarget', this.attrs.B)
    this.geometry.setAttribute('aNormalA', this.attrs.normalA)
    this.geometry.setAttribute('aNormalB', this.attrs.normalB)
    this.geometry.setAttribute('aPrevA', this.attrs.prevA)
    this.geometry.setAttribute('aPrevB', this.attrs.prevB)
    this.geometry.setAttribute('aMid', this.attrs.mid)
    this.geometry.setAttribute('aColorA', this.attrs.colorA)
    this.geometry.setAttribute('aColorB', this.attrs.colorB)
    // (14 vertex attributes in all — WebGL2 guarantees 16, so there's no
    // room for "previous colour" buffers too; see _replace)
    this.geometry.setAttribute('aScatter', new THREE.BufferAttribute(repeatTo(scatter, total * 3), 3))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1))
    this.geometry.setAttribute('aRank', new THREE.BufferAttribute(ranks, 1))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(dotSizes, 1))
    this._write(this.attrs.normalA, FACING_NORMALS)
    this._write(this.attrs.normalB, FACING_NORMALS)

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false, // dots don't hide each other — they glow together
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uSize: { value: p.size },
        uMaxSize: { value: p.maxSize }, // CSS px
        uMinSize: { value: p.minSize }, // device px
        uWhiteDotSize: { value: config.intro.dustSize }, // the waiting dust keeps small dots
        uWhiteAlpha: { value: config.intro.dustAlpha },
        uBigAlpha: { value: p.dimAlpha }, // brightness of the smallest dots (the biggest are full)
        uScaleTop: { value: p.scaleTop },
        uEdge: { value: p.edge }, // fragment: px of anti-aliased edge (crisp dots)
        uHalo: { value: p.glow.radius - 1 }, // vertex: the sprite grows by this × the core, for the halo
        uGlowAlpha: { value: p.glow.alpha }, // fragment: the halo's brightness at the core's edge
        uHaloA: { value: 1 }, // target A's halo × (layout.halo)
        uHaloB: { value: 1 }, // …target B
        uShareA: { value: 1 }, // the share of dots target A shows (config.particles.share)
        uShareB: { value: 1 }, // …target B
        uWhiteCore: { value: config.intro.dustCore }, // fragment: the dust keeps its soft profile
        uAlpha: { value: p.alpha },
        uFog: { value: new THREE.Vector2(p.fog.near, p.fog.far) },
        uDepthSize: { value: p.depthSize },
        uPerspective: { value: p.perspective },
        uDriftAmp: { value: p.drift.amplitude },
        uDriftSpeed: { value: p.drift.speed },
        uMatrixA: { value: new THREE.Matrix4() },
        uMatrixB: { value: new THREE.Matrix4() },
        uAlphaA: { value: 1 },
        uAlphaB: { value: 1 },
        uProgress: { value: 0 },
        uPath: { value: PATHS.legs },
        uMidMode: { value: MIDS.scatter },
        uArcSmooth: { value: 0 },
        uLegSplit: { value: 0.5 },
        uBurst: { value: 1 },
        uScatter: { value: 0 },
        uStagger: { value: THREE.MathUtils.clamp(t.stagger, 0, 0.9) },
        uHold: { value: 0 },
        uTurbulence: { value: p.turbulence },
        uScatterSize: { value: p.scatterSize },
        uScatterAlpha: { value: p.scatterAlpha },
        uTwinkle: { value: p.scatterTwinkle },
        // Directional cloud (scroll transitions) + contact outro
        uCloudExpand: { value: new THREE.Vector2(...t.cloudExpand) },
        uCloudDrift: { value: t.cloudDrift },
        uCloudNoise: { value: t.cloudNoise },
        uCloudNoiseScale: { value: t.cloudNoiseScale },
        uCloudAlpha: { value: t.cloudAlpha },
        uOutroExpand: { value: t.outroExpand },
        uOutroAlpha: { value: t.outroAlpha },
        // Disperse path (scroll transitions, the default style)
        uDisperseWindow: { value: new THREE.Vector2(...t.disperseWindow) },
        uDispersePower: { value: t.dispersePower },
        uSwapWindow: { value: new THREE.Vector2(...t.swapWindow) },
        uDisperseExpand: { value: new THREE.Vector2(...t.disperseExpand) },
        uDisperseSpread: { value: t.disperseSpread },
        uDisperseDepth: { value: t.disperseDepth },
        uDisperseNoise: { value: t.disperseNoise },
        uDisperseSize: { value: t.disperseSize },
        uDisperseAlpha: { value: t.disperseAlpha },
        uDustShare: { value: t.dustShare ?? 0 },
        // Clarity: sparkle + depth cue
        uSparkleSize: { value: p.sparkle.size },
        uSparkleAlpha: { value: p.sparkle.alpha },
        uSparkleSpeed: { value: p.sparkle.speed },
        // Per-shape look (set each frame from the two shapes' layouts):
        // shimmer multiplier + purple tint share. 1 / 0 = like every model.
        uDotScaleA: { value: 1 },
        uDotScaleB: { value: 1 },
        uSparkleScaleA: { value: 1 },
        uSparkleScaleB: { value: 1 },
        uTintA: { value: 0 },
        uTintB: { value: 0 },
        // Flow (the hero's launch scene, setFlow): per-slot share, the
        // trail's centre line + waterline in the shape's own units, and the
        // look (speed, slide length, sea speed, still end of the trail)
        uFlowA: { value: 0 },
        uFlowB: { value: 0 },
        // …and how much of the idle wobble each slot's shape gives up (its
        // `calm` style, or its flow: a shape that streams doesn't wobble too)
        uCalmA: { value: 0 },
        uCalmB: { value: 0 },
        uFlowCurve: { value: [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()] },
        uFlowHorizon: { value: 0 },
        uFlowSwirl: { value: new THREE.Vector3(0, 0, 1) }, // the sea's spiral: centre x, y (shape units) + its squash
        uFlowLook: { value: new THREE.Vector4() },
        uTintDeep: { value: srgb(config.logoTint.deep) },
        uTintLight: { value: srgb(config.logoTint.light) },
        // Image colours per slot (set each frame, see _source): 0 = palette
        // shading, 1 = each dot's own colour from the picture (aColorA/B)…
        uSourceA: { value: 0 },
        uSourceB: { value: 0 },
        // …and the same for the shape a replacement morph is leaving (e.g. 0
        // for the procedural stand-in), so its look fades with the particles.
        uPrevSourceA: { value: 0 },
        uPrevSourceB: { value: 0 },
        uBackDim: { value: p.backDim }, // (with the dot look, each section's own `back` instead)
        uDepthRA: { value: 1 }, // target A's own depth along the view (world units, set every frame)
        uDepthRB: { value: 1 },
        uDepthCA: { value: new THREE.Vector3() }, // target A's middle in the world (its depth is measured round it)
        uDepthCB: { value: new THREE.Vector3() },
        uDepthA: { value: 1 }, // layout.depth
        uDepthB: { value: 1 },
        uDepthScale: { value: new THREE.Vector2(...p.depthScale) },
        uRimA: { value: 0 }, // layout.rim
        uRimB: { value: 0 },
        uRimLook: { value: new THREE.Vector3(p.rim.dim, p.rim.bright, p.rim.size) },
        uModelRadius: { value: config.modelFitSize * 0.5 },
        // Visibility / loading screen look
        uVisibleA: { value: 1 },
        uVisibleB: { value: 1 },
        // the extra particles (aRank > 1): 1 = that target is a shape that brings them
        uExtraA: { value: 0 },
        uExtraB: { value: 0 },
        uParkedAlpha: { value: config.intro.parkedAlpha },
        // the waiting dust = the first `parkedParticles` particles (the rest stay hidden)
        uParkedRank: { value: Math.min(1, config.intro.parkedParticles / count) },
        uWhiteA: { value: 0 },
        uWhiteB: { value: 0 },
        uBreath: { value: 0 },
        uBreathCenter: { value: new THREE.Vector3() },
        // Replacement morph (1 = no replacement running)
        uReplaceA: { value: 1 },
        uReplaceB: { value: 1 },
        // Model lighting (config.shading + palette)
        uLightDir: { value: new THREE.Vector3().fromArray(sh.lightDirection).normalize() },
        uWarm: { value: srgb(pal[0].hex) },
        uCool: { value: srgb(pal[1].hex) },
        uPale: { value: srgb(pal[2]?.hex ?? '#ffffff') },
        uWarmHi: { value: srgb(sh.warmHighlight) },
        uCoolHi: { value: srgb(sh.coolHighlight) },
        uRegionScale: { value: sh.regionScale },
        uRegionGradient: { value: sh.regionGradient },
        uRegionSoftness: { value: sh.regionSoftness },
        uRegionBias: { value: sh.regionBias },
        uWhiteShare: { value: sh.whiteShare },
        uColorJitter: { value: sh.colorJitter },
        uRegionDrift: { value: sh.regionDrift },
        uSaturation: { value: sh.saturation },
        uGlow: { value: sh.glow },
        uShadow: { value: sh.shadowBrightness },
        uDotBrightness: { value: new THREE.Vector2(...sh.dotBrightness) },
        uPicDark: { value: srgb(config.palette.picture?.dark ?? '#000000') },
        uPicLight: { value: srgb(config.palette.picture?.light ?? '#ffffff') },
        uPicRemap: { value: config.palette.picture?.remap ?? 0 },
        uPicWhite: { value: config.palette.picture?.whiteFrom ?? 0.6 },
        // The loading sphere's look (config.dotLook → src/shaders/dotLook.glsl)
        ...lookUniforms(),
        uBandA: { value: new THREE.Vector3(0, 1, 0) }, // target A's middle + half-height on screen (set every frame)
        uBandB: { value: new THREE.Vector3(0, 1, 0) },
        uLookA: { value: lookArray() }, // target A's own look values (its section's, packed every frame)
        uLookB: { value: lookArray() },
        // Scatter cloud: anchored at the camera's resting spot, sized on resize
        uViewOrigin: { value: new THREE.Vector3().fromArray(config.camera.position) },
        uFrustum: { value: new THREE.Vector2(1, 1) },
        // Cursor lens (driven by src/cursor/MouseLens.js)
        uMouse: { value: new THREE.Vector3(0, 0, -1) },
        uLensRadius: { value: 1 }, // world units, recomputed from the screen height every frame
        uLensPush: { value: config.lens.push },
        uLensLift: { value: config.lens.lift },
        uLensDustPush: { value: config.lens.dustPush },
        uLensSize: { value: config.lens.sizeBoost },
        uLensFade: { value: 0 }, // 0 = off until enabled after the intro
        // Cursor wake (written by MouseLens): a short trail of stamps behind
        // a FAST cursor, each parting the dots for a moment. A stamp covers
        // the stretch of cursor path since the previous one (from → to), so
        // the trail is one continuous channel. Uniform arrays, not
        // attributes — the 16 attribute slots are nearly all taken.
        uWake: { value: new Float32Array(WAKE_STAMPS * 4) }, // per stamp: xyz = where it ends (world), w = when (uTime clock)
        uWakeFrom: { value: new Float32Array(WAKE_STAMPS * 4) }, // …and where / when that stretch began
        uWakeAmp: { value: new Float32Array(WAKE_STAMPS) }, // per stamp strength (0 = empty slot)
        uWakeOn: { value: 0 }, // 1 while any stamp is still healing (0 = the shader skips the block)
        uWakeShape: { value: new THREE.Vector4(0.45, 0.09, 0.3, 0.9) }, // radius, push (× lens radius), lift, heal seconds
        // Sonar pulse (see pulse()). Per pulse: x = start time (uTime clock),
        // y / z = its strength on target A / B (0 unless that slot holds the
        // pulsed shape), w = 0 for a travelling ring, or the length of a
        // still swell (reduced motion).
        uPulse: { value: new Float32Array(PULSE_SLOTS * 4) },
        uPulseOn: { value: new THREE.Vector2() }, // any pulse running on target A / B (0 = the shader skips it)
        uPulseShape: { value: new THREE.Vector4() }, // speed, band width, life, lift (set below)
        uPulseLook: { value: new THREE.Vector4() }, // CSS px, brightness, whiten, still-swell brightness
      },
    })
    // The sonar pulse look: defaults + config.sonarPulse
    const pl = (this.pulseLook = { ...PULSE_DEFAULTS, ...config.sonarPulse })
    this.uniforms.uPulseShape.value.set(pl.speed, pl.width, pl.life, pl.lift)
    this.uniforms.uPulseLook.value.set(pl.size, pl.brightness, pl.whiten, pl.stillBrightness)
    // One record per pulse slot, re-used forever (strength 0 = free)
    this._pulses = Array.from({ length: PULSE_SLOTS }, () => ({ start: 0, strength: 0, shape: -1, still: 0 }))

    this.points = new THREE.Points(this.geometry, this.material)
    this.points.frustumCulled = false // the shader moves points; skip CPU culling
    this.points.renderOrder = 1

    this._spin = new Float32Array(layouts.length) // accumulated idle spin per shape
  }

  get uniforms() {
    return this.material.uniforms
  }

  // ─────────────────────────────────────────────────────────────
  //  Writing targets (the only way positions ever change)
  // ─────────────────────────────────────────────────────────────

  /** Write a target into a buffer. A `count`-sized target fills the extra
   *  particles' part by repeating itself (they're hidden on it anyway, and
   *  head for the same shape while they fade out). */
  _write(attr, array) {
    if (array.length >= attr.array.length) attr.array.set(array.subarray(0, attr.array.length))
    else for (let o = 0; o < attr.array.length; o += array.length) attr.array.set(array.subarray(0, Math.min(array.length, attr.array.length - o)), o)
    attr.needsUpdate = true
  }

  /** 1 if that section shape was sampled with the extra particles too (the hero scene), else 0. */
  _extras(index) {
    return index >= 0 && this.shapes[index]?.points.length > this.count * 3 ? 1 : 0
  }

  /**
   * Put a target into slot 'A' or 'B'.
   *   { points, visible = 1, white = 0 }      a world-space target (digit, cluster, scatter)
   *   { shape: index, visible = 1, white = 0 } a section shape, placed by its layout
   */
  setTarget(slotName, { points, shape = -1, visible = 1, white = 0 }) {
    this._finishReplace(slotName)
    const isA = slotName === 'A'
    if (shape >= 0) {
      const s = this.shapes[shape]
      this._write(isA ? this.attrs.A : this.attrs.B, s.points)
      this._write(isA ? this.attrs.normalA : this.attrs.normalB, s.normals)
      // Only image shapes have colours (others use the palette: nothing to upload)
      if (s.colors) this._write(isA ? this.attrs.colorA : this.attrs.colorB, s.colors)
    } else {
      this._write(isA ? this.attrs.A : this.attrs.B, points)
      this._write(isA ? this.attrs.normalA : this.attrs.normalB, FACING_NORMALS)
    }
    this.slots[slotName] = { shape }
    const u = this.uniforms
    u[isA ? 'uExtraA' : 'uExtraB'].value = this._extras(shape)
    u[isA ? 'uVisibleA' : 'uVisibleB'].value = visible
    u[isA ? 'uWhiteA' : 'uWhiteB'].value = white
  }

  /** Copy whatever slot B shows into slot A (after a journey finished). */
  promoteBtoA() {
    this._finishReplace('B')
    this._write(this.attrs.A, this.attrs.B.array)
    this._write(this.attrs.normalA, this.attrs.normalB.array)
    if (this.shapes[this.slots.B.shape]?.colors) this._write(this.attrs.colorA, this.attrs.colorB.array)
    this.slots.A = { ...this.slots.B }
    this.uniforms.uVisibleA.value = this.uniforms.uVisibleB.value
    this.uniforms.uExtraA.value = this.uniforms.uExtraB.value
    this.uniforms.uWhiteA.value = this.uniforms.uWhiteB.value
  }

  /** The custom in-between stop (the custom cluster). */
  setMid(points) {
    this._write(this.attrs.mid, points)
  }

  /**
   * How particles travel from A to B.
   *   'legs'     A → in-between → B (with a pause at the in-between)
   *   'arc'      one continuous swoop through the in-between
   *   'direct'   straight A → B
   *   'disperse' A dissolves into dust across the screen, the dust gathers
   *              into B (scroll transitions; `mid` is ignored)
   * `mid`: 'custom' (setMid — the custom cluster), 'scatter' (the
   *        full-screen starfield) or 'cloud' (directional cloud, scroll)
   * `smooth`: 'arc' only — 0 = burst timing, 1 = smooth in-out
   */
  setPath(path, { mid = 'scatter', split = 0.5, hold = 0, stagger, turbulence, burst = 1, smooth = 0 } = {}) {
    const u = this.uniforms
    u.uPath.value = PATHS[path]
    u.uMidMode.value = MIDS[mid]
    u.uArcSmooth.value = smooth
    u.uLegSplit.value = split
    u.uHold.value = hold
    u.uBurst.value = burst
    if (stagger !== undefined) u.uStagger.value = THREE.MathUtils.clamp(stagger, 0, 0.9)
    if (turbulence !== undefined) u.uTurbulence.value = turbulence
  }

  // ─────────────────────────────────────────────────────────────
  //  Section shapes (models)
  // ─────────────────────────────────────────────────────────────

  /**
   * Store a section's shape ({ points, normals, colors? }, exactly count × 3
   * each; `colors` only for image shapes). If that shape is on screen right
   * now and `morph` is on, the particles blend from the old shape to the new
   * one instead of jumping — colours included (e.g. the procedural stand-in's
   * palette look → the picture's own colours).
   */
  setShape(index, shape, { morph = true, duration = config.intro.heroSwapDuration } = {}) {
    const old = this.shapes[index]
    this.shapes[index] = shape
    this.extents[index] = measure(shape.points)
    // a new shape: its flow (if any) is set up again
    if (index === this._flowIndex) this._flowIndex = undefined
    if (this.flowLocal?.index === index) this.flowLocal = null
    for (const slotName of ['A', 'B']) {
      if (this.slots[slotName].shape !== index) continue
      if (morph && old) this._replace(slotName, shape, duration, !!old.colors)
      else this.setTarget(slotName, { shape: index })
    }
    this.onShapeChange?.(index)
  }

  _replace(slotName, shape, duration, oldHadColors = false) {
    const isA = slotName === 'A'
    const attr = isA ? this.attrs.A : this.attrs.B
    const prev = isA ? this.attrs.prevA : this.attrs.prevB
    const uniform = this.uniforms[isA ? 'uReplaceA' : 'uReplaceB']
    this._finishReplace(slotName)
    // old shape → aPrev, new shape → the slot, then blend 0 → 1
    this._write(prev, attr.array)
    this._write(attr, shape.points)
    this._write(isA ? this.attrs.normalA : this.attrs.normalB, shape.normals)
    // Colours: the new ones go straight into the slot, and the old shape's
    // look fades out per particle through uPrevSource (see update()). A
    // colourless old shape uses the palette, so it needs no colour buffer;
    // a colourless NEW shape leaves the old colours in place, so they fade
    // out properly too. Only if both carry colours do the dots switch colour
    // at once (there's no spare attribute for a second set).
    if (shape.colors) this._write(isA ? this.attrs.colorA : this.attrs.colorB, shape.colors)
    this._prevColors[slotName] = oldHadColors
    uniform.value = 0
    this._replaceTweens[slotName] = gsap.to(uniform, {
      value: 1,
      duration,
      ease: 'none', // the shader eases each particle (staggered smoothstep)
      onComplete: () => (this._replaceTweens[slotName] = null),
    })
  }

  _finishReplace(slotName) {
    this._replaceTweens[slotName]?.kill()
    this._replaceTweens[slotName] = null
    this.uniforms[slotName === 'A' ? 'uReplaceA' : 'uReplaceB'].value = 1
  }

  /**
   * Hand control to the scroll sections. Called when the hero has formed in
   * slot B: the hero moves to slot A (visually identical), and any running
   * replacement morph carries over without a jump.
   */
  enterScrollMode() {
    const u = this.uniforms
    const pending = this._replaceTweens.B && this.slots.B.shape === 0
      ? {
          value: u.uReplaceB.value,
          prev: this.attrs.prevB.array.slice(),
          prevColors: this._prevColors.B,
          // An image shape being replaced by a colourless one left its colours
          // in aColorB (see _replace) — they have to move to slot A with it.
          colors: this._prevColors.B && !this.shapes[0]?.colors ? this.attrs.colorB.array.slice() : null,
          left: this._replaceTweens.B.duration() * (1 - this._replaceTweens.B.progress()),
        }
      : null

    this.mode = 'scroll'
    this._pairA = -1
    this._pairB = -1
    this._finishReplace('A')
    this._finishReplace('B')
    // Scroll transitions. 'disperse' (default): the model dissolves into
    // fine dust across the screen, then the dust gathers into the next
    // model. 'cloud': the older staggered swoop through a directional cloud.
    const t = config.particles.transition
    if (t.style === 'cloud') {
      this.setPath('arc', { mid: 'cloud', smooth: 1, stagger: t.cloudStagger, turbulence: config.particles.turbulence })
    } else {
      this.setPath('disperse', { mid: 'cloud', stagger: t.stagger, turbulence: 0 })
    }
    this._setPair(0, Math.min(1, this.shapes.length - 1))
    u.uProgress.value = 0

    if (pending) {
      this._write(this.attrs.prevA, pending.prev)
      if (pending.colors) this._write(this.attrs.colorA, pending.colors)
      this._prevColors.A = pending.prevColors
      u.uReplaceA.value = pending.value
      this._replaceTweens.A = gsap.to(u.uReplaceA, {
        value: 1,
        duration: Math.max(pending.left, 0.01),
        ease: 'none',
        onComplete: () => (this._replaceTweens.A = null),
      })
    }
  }

  /**
   * A shape's depth along the line of sight, in world units: its local
   * half-extents seen from the camera (they turn as the shape spins and
   * tilts). The shader measures each dot's front/back against it, round
   * the shape's own middle (written into `centre`).
   */
  /**
   * The look's band for shape `index` placed by `matrix`: its middle (world y)
   * and half-height in the world, so each dot knows how high up its shape it
   * sits (the sphere's blue top / orange bottom). z = 0 for world targets
   * (dust, scatter), which get no thinning.
   */
  _band(index, matrix, out) {
    const ext = this.extents[index]
    if (index < 0 || !ext?.half) return out.set(0, 1, 0)
    const e = matrix.elements // column-major: row 1 = e[1], e[5], e[9], e[13]
    const { mid, half } = ext
    const cy = e[1] * mid[0] + e[5] * mid[1] + e[9] * mid[2] + e[13]
    const hy = Math.abs(e[1]) * half[0] + Math.abs(e[5]) * half[1] + Math.abs(e[9]) * half[2]
    return out.set(cy, Math.max(hy, 1e-3), 1)
  }

  _viewDepth(index, matrix, centre) {
    const ext = index >= 0 ? this.extents[index] : null
    const e = matrix.elements
    if (!ext?.half || !this.camera) {
      centre.set(e[12], e[13], e[14])
      return 1
    }
    const [mx, my, mz] = ext.mid
    centre.set(e[0] * mx + e[4] * my + e[8] * mz + e[12], e[1] * mx + e[5] * my + e[9] * mz + e[13], e[2] * mx + e[6] * my + e[10] * mz + e[14])
    const cx = this.camera.position.x - centre.x
    const cy = this.camera.position.y - centre.y
    const cz = this.camera.position.z - centre.z
    const len = Math.hypot(cx, cy, cz) || 1
    let d = 0
    for (let k = 0; k < 3; k++) {
      // column k = the local axis k in world space (× the layout's scale)
      const ax = e[k * 4], ay = e[k * 4 + 1], az = e[k * 4 + 2]
      d += ext.half[k] * Math.abs(ax * cx + ay * cy + az * cz) / len
    }
    return Math.max(d, 1e-3)
  }

  /** Copy shape data into the A/B slots (scroll mode, only when the pair changes). */
  _setPair(a, b) {
    if (a === this._pairA && b === this._pairB) return
    if (a !== this._pairA) this.setTarget('A', { shape: a })
    if (b !== this._pairB) this.setTarget('B', { shape: b })
    this._pairA = a
    this._pairB = b
  }

  _composeMatrix(index, target) {
    if (index < 0) return target.identity() // world-space target
    const l = this.layouts[index]
    _pos.set(l.x, l.y, l.z)
    _euler.set(l.rx, l.ry + this._spin[index], l.rz)
    _quat.setFromEuler(_euler)
    _scale.setScalar(l.scale)
    return target.compose(_pos, _quat, _scale)
  }

  /**
   * Layout of the model the viewer is looking at right now
   * (shape A until halfway through a transition, then shape B).
   */
  getFocusLayout() {
    const slot = this.uniforms.uProgress.value < 0.5 ? this.slots.A : this.slots.B
    return this.layouts[Math.max(slot.shape, 0)]
  }

  // ─────────────────────────────────────────────────────────────
  //  Sonar pulse
  // ─────────────────────────────────────────────────────────────

  /**
   * Send a sonar pulse through shape `shapeIndex`: a bright, slightly lifted
   * ring that travels outward from the shape's centre across its own flat
   * XZ plane (the sonar rings lie in it), brightening and enlarging the dots
   * it passes and fading as it goes. The shader does all the work from a
   * start time, so nothing runs per pulse in JavaScript; up to 3 run at once
   * (a 4th replaces the oldest). It only shows while that shape is formed in
   * one of the two slots — on the dust between sections it fades to nothing.
   *
   *   delay     seconds before it sets off (queue a train of pulses at once)
   *   strength  multiplier (1 = the configured look)
   *   still     a single soft brightness swell of the whole shape instead,
   *             with no movement (the default under reduced motion)
   */
  /**
   * Flow for a picture shape (the hero's launch scene): its trail's centre
   * line and waterline, given in fractions of the picture
   * (config.models.<name>.flow), are moved into the shape's own units —
   * through the part of the picture its dots cover (imageRect) and the size
   * they were scaled to (extents) — for the shader and `flowLocal`. Call
   * after setShape(); any later shape for that slot (e.g. a stand-in) turns
   * it off again. Reduced motion: the trail is still set up, the dots don't
   * stream.
   */
  setFlow(index, flow) {
    const shape = this.shapes[index]
    const ext = this.extents[index]
    if (!flow || !shape?.imageRect || !ext) return
    const [x0, y0, x1, y1] = shape.imageRect
    const toLocal = ([fx, fy]) =>
      new THREE.Vector2(((fx - x0) / (x1 - x0) - 0.5) * ext.width, (0.5 - (fy - y0) / (y1 - y0)) * ext.height)
    const u = this.material.uniforms
    flow.curve.forEach((p, i) => u.uFlowCurve.value[i].copy(toLocal(p)))
    u.uFlowHorizon.value = toLocal([0, flow.horizon]).y
    const swirl = toLocal(flow.swirl)
    u.uFlowSwirl.value.set(swirl.x, swirl.y, flow.swirl[2])
    u.uFlowLook.value.set(flow.speed, flow.length, flow.seaSpeed, flow.still)
    // The trail in the shape's own units, for whatever rides it (the hero's rocket)
    // (…and how deep the trail's last stretch sits, for a scene set in depth:
    // the mean z of the dots round its end)
    const end = u.uFlowCurve.value[3]
    const near = (0.04 * ext.width) ** 2
    let z = 0
    let hits = 0
    for (let i = 0; i < shape.points.length; i += 3) {
      const dx = shape.points[i] - end.x
      const dy = shape.points[i + 1] - end.y
      if (dx * dx + dy * dy > near) continue
      z += shape.points[i + 2]
      hits++
    }
    this.flowLocal = { index, curve: u.uFlowCurve.value, z: hits ? z / hits : 0 }
    this._flowIndex = prefersReducedMotion ? undefined : index // reduced motion: the dots don't stream
  }

  pulse(shapeIndex, { delay = 0, strength = 1, still = prefersReducedMotion } = {}) {
    const now = this.uniforms.uTime.value
    // a free slot, or else the one that started first
    let slot = this._pulses[0]
    for (const p of this._pulses) {
      if (p.strength <= 0) { slot = p; break }
      if (p.start < slot.start) slot = p
    }
    slot.start = now + Math.max(delay, 0)
    slot.strength = strength
    slot.shape = shapeIndex
    slot.still = still ? this.pulseLook.stillLife : 0
  }

  /** Pulses → shader uniforms: per slot, its strength on target A and B. */
  _updatePulses(sa, sb) {
    const u = this.uniforms
    const data = u.uPulse.value
    const now = u.uTime.value
    let onA = 0
    let onB = 0
    for (let i = 0; i < PULSE_SLOTS; i++) {
      const p = this._pulses[i]
      const age = now - p.start
      if (p.strength > 0 && age >= (p.still || this.pulseLook.life)) p.strength = 0 // finished: slot free
      const running = p.strength > 0 && age >= 0
      const a = running && p.shape === sa ? p.strength : 0
      const b = running && p.shape === sb ? p.strength : 0
      data[i * 4] = p.start
      data[i * 4 + 1] = a
      data[i * 4 + 2] = b
      data[i * 4 + 3] = p.still
      if (a > 0) onA = 1
      if (b > 0) onB = 1
    }
    u.uPulseOn.value.set(onA, onB)
  }

  resize(sizes) {
    this.uniforms.uPixelRatio.value = sizes.pixelRatio
    // Camera aspect is already updated (Experience.resize runs it first)
    frustumScale(this.camera, this.uniforms.uFrustum.value)
  }

  update(elapsed, delta) {
    const u = this.uniforms
    for (let i = 0; i < this._spin.length; i++) this._spin[i] += this.layouts[i].spin * delta
    u.uTime.value = elapsed

    if (this.mode === 'scroll') {
      const last = this.shapes.length - 1
      const morph = THREE.MathUtils.clamp(this.state.morph, 0, last)
      // Which pair of shapes are we between? Keep the current pair while morph
      // is inside [a, a+1] — at exact whole numbers both neighbouring pairs look
      // identical (a fully formed shape), so swapping there is seamless and a
      // resting scroll never re-uploads buffers.
      let a = this._pairA
      if (a < 0 || a >= last || morph < a || morph > a + 1) {
        a = Math.min(Math.floor(morph), Math.max(last - 1, 0))
      }
      const b = Math.min(a + 1, last)
      this._setPair(a, b)
      u.uProgress.value = b === a ? 0 : THREE.MathUtils.clamp(morph - a, 0, 1)
      u.uScatter.value = this.state.scatter
    } else {
      u.uProgress.value = this.manual.progress
      u.uScatter.value = 0
    }

    const sa = this.slots.A.shape
    const sb = this.slots.B.shape
    this._composeMatrix(sa, u.uMatrixA.value)
    this._composeMatrix(sb, u.uMatrixB.value)
    this._band(sa, u.uMatrixA.value, u.uBandA.value)
    this._band(sb, u.uMatrixB.value, u.uBandB.value)
    // each target's own look values (dust, scatter, digits: the page-wide ones)
    packLook((sa >= 0 && this.layouts[sa].look) || this._pageLook, u.uLookA.value)
    packLook((sb >= 0 && this.layouts[sb].look) || this._pageLook, u.uLookB.value)
    u.uAlphaA.value = sa >= 0 ? this.layouts[sa].alpha : 1
    u.uAlphaB.value = sb >= 0 ? this.layouts[sb].alpha : 1
    u.uDotScaleA.value = sa >= 0 ? this.layouts[sa].dotSize : 1
    u.uDotScaleB.value = sb >= 0 ? this.layouts[sb].dotSize : 1
    // spacing: each shape shows only part of its dots (world-space targets show them all)
    u.uHaloA.value = sa >= 0 ? this.layouts[sa].halo : 1
    u.uHaloB.value = sb >= 0 ? this.layouts[sb].halo : 1
    u.uShareA.value = sa >= 0 ? (this.layouts[sa].share ?? config.particles.share) * this.density : 1
    u.uShareB.value = sb >= 0 ? (this.layouts[sb].share ?? config.particles.share) * this.density : 1
    u.uSparkleScaleA.value = sa >= 0 ? this.layouts[sa].sparkle : 1
    u.uSparkleScaleB.value = sb >= 0 ? this.layouts[sb].sparkle : 1
    u.uDepthA.value = sa >= 0 ? this.layouts[sa].depth : 1
    u.uDepthB.value = sb >= 0 ? this.layouts[sb].depth : 1
    u.uRimA.value = sa >= 0 ? this.layouts[sa].rim : 0
    u.uRimB.value = sb >= 0 ? this.layouts[sb].rim : 0
    u.uDepthRA.value = this._viewDepth(sa, u.uMatrixA.value, u.uDepthCA.value)
    u.uDepthRB.value = this._viewDepth(sb, u.uMatrixB.value, u.uDepthCB.value)
    u.uTintA.value = sa >= 0 ? this.layouts[sa].tint : 0
    u.uTintB.value = sb >= 0 ? this.layouts[sb].tint : 0
    // (kept in step every frame: a slot's shape can be replaced, e.g. the
    //  hero's procedural stand-in by the picture and its extra particles)
    u.uExtraA.value = this._extras(sa)
    u.uExtraB.value = this._extras(sb)
    // flow only runs on the shape it was set up for (not its procedural stand-in)
    u.uFlowA.value = sa >= 0 && sa === this._flowIndex ? this.layouts[sa].flow : 0
    u.uFlowB.value = sb >= 0 && sb === this._flowIndex ? this.layouts[sb].flow : 0
    u.uCalmA.value = sa >= 0 ? Math.max(this.layouts[sa].calm, u.uFlowA.value) : 0
    u.uCalmB.value = sb >= 0 ? Math.max(this.layouts[sb].calm, u.uFlowB.value) : 0
    u.uSourceA.value = this._source(sa)
    u.uSourceB.value = this._source(sb)
    // Outside a replacement morph the "previous" source is simply the current
    // one (the shader then gets exactly uSource, whatever happened before).
    u.uPrevSourceA.value = this._replaceTweens.A ? this._source(sa, this._prevColors.A) : u.uSourceA.value
    u.uPrevSourceB.value = this._replaceTweens.B ? this._source(sb, this._prevColors.B) : u.uSourceB.value
    this._updatePulses(sa, sb)
  }

  /**
   * How much shape `index` shows its own (image) colours, 0..1: its layout's
   * `source` (1 when left undefined), but always 0 for a shape without
   * colours and for world targets (dust, scatter).
   */
  _source(index, hasColors = !!this.shapes[index]?.colors) {
    if (index < 0 || !hasColors) return 0
    return THREE.MathUtils.clamp(this.layouts[index].source ?? 1, 0, 1)
  }

  dispose() {
    this._finishReplace('A')
    this._finishReplace('B')
    this.geometry.dispose()
    this.material.dispose()
    this.points.removeFromParent()
  }
}

/** Width (x) and height (y) of a shape's points, in its own local units. */
/** `array` repeated to exactly `length` values. */
function repeatTo(array, length) {
  if (array.length === length) return array
  const out = new Float32Array(length)
  for (let o = 0; o < length; o += array.length) out.set(array.subarray(0, Math.min(array.length, length - o)), o)
  return out
}

function measure(points) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i]
    const y = points[i + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  // the shape's middle and half-extents on each local axis (5th–95th
  // percentile, so a few stray dots don't stretch them) — the depth cue
  // turns them into the shape's depth along the view each frame
  const mid = [0, 0, 0]
  const half = [0, 1, 2].map((k) => {
    const v = []
    for (let i = k; i < points.length; i += 3 * 7) v.push(points[i])
    v.sort((a, b) => a - b)
    const lo = v[Math.floor(0.05 * (v.length - 1))] || 0
    const hi = v[Math.floor(0.95 * (v.length - 1))] || 0
    mid[k] = (lo + hi) / 2
    return Math.max((hi - lo) / 2, 1e-3)
  })
  return { width: Math.max(x1 - x0, 1e-3), height: Math.max(y1 - y0, 1e-3), half, mid }
}
