/**
 * ─────────────────────────────────────────────────────────────
 *  TWEAKABLES — every number a designer might want to play with.
 *  Change a value, save, and Vite hot-reloads the page.
 * ─────────────────────────────────────────────────────────────
 */

import { SPHERE_DEFAULTS as SPHERE } from './site/dotSphere.js'
import { BLUES } from './theme/blues.js'

// ── Device / accessibility detection (read once at start-up) ──
const mq = (q) => typeof window !== 'undefined' && window.matchMedia(q).matches

/** Touch-first device (phones/tablets): no custom cursor, no cursor lens. */
export const isTouch = mq('(hover: none), (pointer: coarse)')
/** Phones get fewer particles (either way up). Tablets get the full count: their
 *  screens are as big as a laptop's, and half the dots left the shapes barely
 *  visible there (2026-12-16). */
export const isMobile = typeof window !== 'undefined' && (window.innerWidth < 600 || (isTouch && Math.min(window.innerWidth, window.innerHeight) < 600))
/** Upright phones: the tall hero picture, and the logo in the gap above the
 *  contact panel. Asked live (a window can be resized, a phone turned). Keep in
 *  step with the same query in index.html (<picture>) and site.css (.hero-launch). */
export const phoneQuery = '(max-aspect-ratio: 9/10) and (max-width: 600px)'
export const isPhonePortrait = () => mq(phoneQuery)
const tallHero = isPhonePortrait()
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams()

/** User asked the OS for less motion: we calm everything down.
 *  (Add ?reduced-motion to the URL to preview this mode.) */
export const prefersReducedMotion = mq('(prefers-reduced-motion: reduce)') || params.has('reduced-motion')
/** ?debug → FPS meter · ?debug=orbit → plus OrbitControls */
export const isDebug = params.has('debug')
export const debugMode = params.get('debug') || ''

/**
 * THE particle count. Every shape — waiting dust, the in-between
 * cluster, the scatter, the procedural planet and every sampled model —
 * is built with exactly this many positions, so the one particle system is
 * created once and never resized.
 */
// Tiny, crisp dots — a little sparser than the reference so each model
// reads airy (was 30000 / 14000). (The waiting dust
// doesn't change with this — see intro.parkedParticles.)
export const PARTICLE_COUNT = 20000
export const PARTICLE_COUNT_MOBILE = 10000
/**
 * The painted hero scene (the launch) is drawn with more dots. The extra ones
 * exist only on that shape
 * (ParticleSystem: "extra" particles, hidden everywhere else), so every other
 * shape, the dust and the transitions keep PARTICLE_COUNT dots, exactly as
 * before.
 */
export const SCENE_PARTICLE_COUNT = 30000
export const SCENE_PARTICLE_COUNT_MOBILE = 12000

/** Base particle dot size in CSS pixels (the shader multiplies by the pixel ratio). */
// Measured on the reference (retina): most dots are 1–4 device px = 0.5–2 CSS px.
export const PARTICLE_SIZE = 1.5 // CSS px: fewer, larger, clearly separate dots with dark between them (was 1.2 → a fine, dense dust)
export const PARTICLE_SIZE_MOBILE = 1.4 // CSS px (was 1.2)

/** Cursor lens (see `lens` below for the details). Matches the reference. */
export const LENS_RADIUS = 0.32 // size of the lens as a share of the SCREEN HEIGHT (usta.agency: 4 of its world units ≈ 290px of 900; was 0.29)
export const LENS_SIZE = 0 // CSS px added to the dots right under the cursor — 0: on usta.agency the dots under the cursor keep their size, they only part (was 1.5)

/**
 * The user's own sphere numbers (2026-11-22, tuned in /sandbox/sphere/),
 * colours aside — every particle effect on the page starts from these.
 * Units as on the sphere: `size` is a dot's sprite in CSS px (its visible
 * width is size ÷ √(softness / ln 2)), at the model's own distance (nearer
 * dots bigger, as before). With softness 0 a dot is a sharp disc and `size`
 * is its width.
 * Then (2026-11-23) the user asked for the page's dots to be like
 * usta.agency's — sharp, never blurred (also under the cursor): size,
 * sizeJitter and softness are now usta's (sphere: 5.1 / 0.08 / 12; the
 * loading screen's sphere keeps those, src/site/dotSphere.js).
 * (The sphere's count / pole packs / shell thickness / surface bumps / spin
 * describe the ball itself; a section's shape and spin live in its layout.)
 */
export const LOOK_VALUES = {
  size: 1.5, // CSS px: with softness 0, the dot's width (usta.agency: sharp discs ~0.6–1.9 CSS px on retina)
  sizeJitter: 0.45, // ± share of random size variation (usta: a wide spread of sizes)
  minSize: 0, // never smaller than this (CSS px); below one device px a dot dims instead
  softness: 0, // 0 = sharp discs (usta.agency); > 0 = soft gaussian dots (the sphere's 12)
  backSize: 0.88, // dot size on the far side of a shape
  back: 0.7, // brightness of the far side
  rim: 0.2, // extra brightness where a surface turns edge-on…
  rimPow: 0.5, // …and how wide that band is
  twinkle: 0.7, // brightness flicker: 0 = steady, 1 = full blink
  twinkleSpeed: 3,
  dimSpread: 0.42, // 0 = every dot equally bright, 1 = some dots fade to nothing
  gain: 1.45, // overall brightness
  polePow: 0, // brightness ∝ |height in the shape|^polePow (0 = even)…
  poleFloor: 0.3, // …but never below this
  jitter: 0.03, // each dot's tiny wander, in shape radii
  // fewer dots toward a shape's middle (the sphere's dark equator):
  bandStrength: 0.5, // 0 = off, 1 = as on the sphere (its middle nearly empty)
  floor: 0.12, // keep-chance at the middle, top half…
  floorBottom: 0.16, // …bottom half
  densityPow: 1, // how fast it fills toward the top and bottom
  gap: 0.4, // a nearly empty band right at the middle (half-width, in height)
}

/**
 * The hero scene's two pictures: `wide` (laptops, tablets) and `tall` (upright
 * phones). Everything that has to match the picture lives together here, so the
 * dots, the trail they stream along and the rocket at its end always belong to
 * the same one. The numbers are the painter's (scripts/paint-hero-launch.py).
 *
 * image.resolution: sampled at full size (the default 640 px blurs the sea's
 *   thin lines and the rocket away). image.scene: set in depth like a stage
 *   (imageShape.js → scene): the sea runs toward the viewer, the plume and its
 *   clouds are a thick body standing on it.
 * flow (sections.hero.style.flow): the plume's dots stream down the trail, away
 *   from the rocket, and the sea's drift along their lines. Each dot slides
 *   `length` and starts over, fading in and out, so the shape never changes.
 *   curve / horizon: the trail's centre line (cubic Bezier) and the waterline,
 *   in fractions of the picture. swirl: where the exhaust lands and winds out
 *   over the water as a spiral: its centre [u, v], and how flat it looks from
 *   this low (height ÷ width).
 * rocket (src/scene/HeroRocket.js): a tiny craft with a star of light at the
 *   trail's last point. size: the sprite's box in model units (the craft is
 *   ~1/4 of it); minPx: …but never smaller than this on screen (CSS px).
 * dotSize: this picture's dots × (sections.hero.style.dotSize).
 */
const HERO_IMAGE = { crop: [0, 0, 1, 1], alphaPower: 1.7, despeckle: 0, depth: 0, backShare: 0, rim: 0, outline: 1, outlineWidth: 0.003, colorBoost: 1.6, minBrightness: 0.3 }
const HERO_FLOW = {
  // (kept short and slow: a longer slide smears the plume's billows)
  speed: 0.032, // trail, model units / second (the scene is 4 units across)
  seaSpeed: 0.022, // sea, model units / second
  length: 0.07, // how far a dot slides before it starts over (model units)
  still: 0.96, // the rocket end of the trail (curve t above this) stays still
}
const HERO_PICTURES = {
  wide: {
    url: '/assets/hero-launch.webp',
    image: { ...HERO_IMAGE, resolution: 2600, scene: { horizon: 0.7, ground: 0.14, stand: 0.7, volume: 0.037 } },
    flow: { ...HERO_FLOW, curve: [[0.7338, 0.7], [0.8015, 0.42], [0.6932, 0.133], [0.5492, 0.06]], horizon: 0.7, swirl: [0.7338, 0.8154, 0.385] },
    rocket: { size: 0.27, minPx: 120 },
    dotSize: 1.3,
  },
  tall: {
    url: '/assets/hero-launch-tall.webp',
    image: { ...HERO_IMAGE, resolution: 1500, scene: { horizon: 0.8, ground: 0.22, stand: 0.8, volume: 0.06 } },
    flow: { ...HERO_FLOW, curve: [[0.89, 0.8], [1.0, 0.62], [0.62, 0.495], [0.3, 0.455]], horizon: 0.8, swirl: [0.89, 0.8769, 0.385] },
    rocket: { size: 0.43, minPx: 76 },
    dotSize: 1.1,
  },
}

/** Point the hero at the picture this screen shows; returns its name. */
export function useHeroPicture() {
  const name = isPhonePortrait() ? 'tall' : 'wide'
  const { dotSize, ...model } = HERO_PICTURES[name]
  Object.assign(config.models.launch, model)
  config.sections.hero.style.dotSize = dotSize
  return name
}

export const config = {
  renderer: {
    background: '#000000', // page background (the canvas itself is transparent)
    maxPixelRatio: 2, // retina screens render at most 2× — 3× costs a lot for little gain
    antialias: true,
    // Adaptive quality: if the average frame takes longer than this (ms),
    // the pixel ratio steps down (never below minPixelRatio). It never steps
    // back up, so it can't flicker between settings.
    adaptive: { slowFrameMs: 40, step: 0.25, minPixelRatio: 1 }, // 40ms ≈ below 25 fps
  },

  camera: {
    fov: 35,
    near: 0.1,
    far: 200,
    position: [0, 0, 14],
    // Mouse swing (like the reference): the camera slides toward the mouse and
    // keeps looking at the model, so the whole scene turns as you move.
    swing: {
      angle: 18, // degrees the scene turns with the mouse at the screen edge (0 = off; was a ~1.5° drift)
      vertical: 1, // up/down swing compared to left/right (0 = only left/right)
      speed: 4, // how quickly the camera follows the mouse (per second — lower = floatier)
    },
  },

  // ── The main particle cloud that forms the models ──
  particles: {
    // Fine "dust" look: many tiny, crisp dots with a wide brightness range —
    // the model's shape comes from density, not from big glowing particles.
    count: isMobile ? PARTICLE_COUNT_MOBILE : PARTICLE_COUNT,
    sceneCount: isMobile ? SCENE_PARTICLE_COUNT_MOBILE : SCENE_PARTICLE_COUNT, // the painted scenes' own, larger count (see above)
    testCount: 500, // used by ?test — handy for checking the shader with few points
    size: isMobile ? PARTICLE_SIZE_MOBILE : PARTICLE_SIZE, // base dot size in CSS pixels
    maxSize: 5, // CSS px: no dot's core is ever drawn bigger than this (no blobs near the camera)
    minSize: 1.5, // DEVICE px: no dot is drawn smaller (sub-pixel dots shimmer as they move)
    // Per-particle size multiplier (attribute aSize):
    // Per-dot size and brightness, as on usta.agency: each dot gets a random
    // scale s (0…1); its size is max(1/3, s) × scaleTop × the base size, and
    // its brightness rises with its size (the smallest at dimAlpha, the
    // biggest full) — a few big bright dots among many small faint ones.
    scaleTop: 1.8,
    dimAlpha: 0.25,
    // Spacing: each model shows only this share of its dots (a fixed random
    // pick), so the dots stand clearly apart with dark between them, like
    // stars. A section can set its own (sections.<id>.style.share).
    share: 0.3,
    // Glow: every model dot gets a faint soft halo round its crisp core.
    // radius = the halo's reach as a multiple of the core (1 = no halo);
    // alpha = how bright the halo is at the core's edge.
    glow: { radius: 1, alpha: 0 }, // off: usta.agency's dots are plain discs (was { radius: 2.4, alpha: 0.22 })
    edge: 1, // DEVICE px of anti-aliased rim: 1 = crisp pin-point, 2–3 = softer edge (waiting-dust dots keep their own look)
    alpha: 1, // overall opacity (was 0.55 for the big soft dots — tiny dots overlap far less)
    // Sparkle: every dot gently pulses in size + brightness at its own pace,
    // so the model glitters even when nothing moves (0 = off)
    sparkle: { size: 0.3, alpha: 0.15, speed: 5 }, // usta.agency: a quick size twinkle, the brightness steady
    // Depth cue: the far half of a model is up to this much dimmer, so the
    // front surface reads crisp and solid (0 = off, 1 = back is invisible)
    backDim: 0.8, // usta.agency: the far side fades to 20% — the main depth cue
    // Depth size (2026-11-22, after the user's dotted-sphere reference): dots
    // at the back of a model are this much smaller, at its front this much
    // bigger, measured against the model's OWN depth — camera perspective
    // alone is too weak at this distance (models are 16–23 units away but only
    // 1–3 deep). A section can soften it: sections.<id>.style.depth (0–1).
    depthScale: [0.6, 1.3],
    // Rim (outline): where a 3D surface turns away from you, its dots get up to
    // `bright` brighter and `size` bigger, and faces toward you `dim` dimmer —
    // the silhouette reads like a drawn stroke. Per section: style.rim (0 = off).
    rim: { dim: 0.7, bright: 0.6, size: 0.35 },
    // Depth fade ("fog"): dots closer than `near` are fully visible, dots
    // farther than `far` (world units from camera) dissolve to nothing.
    fog: { near: 10, far: 55 },
    perspective: 0.5, // dots nearer the camera bigger (0 = off, 1 = real perspective); was 1.5 — depthScale below now does most of the front-big / back-small work
    depthSize: 0.45, // waiting dust only: how much distance shrinks a dot
    // Gentle idle "breathing" of every particle
    drift: { amplitude: 0.09, speed: 0.6 }, // usta.agency: each dot circles up to ~11px, slowly
    turbulence: 0.35, // sideways swing mid-flight — 'cloud' transition style only ('disperse' has none; the loading screen sets its own)
    // How a particle in the hero entrance's full-screen scatter looks (blends into the starfield)
    scatterSize: 0.55, // size multiplier in the hero entrance scatter (star-sized, ~0.5–0.9 CSS px; model dots never below minSize)
    scatterAlpha: 1.0, // alpha multiplier when scattered
    scatterTwinkle: 0.35, // twinkle of the scattered dots in the hero entrance (0 = steady)

    // ── Scroll transitions: model → dust across the screen → next model ──
    // style 'disperse' (like the reference): the model swells and dissolves
    // into fine dust spread across the screen, then the dust gathers into the
    // next model. Timeline of ONE transition (0 = start … 1 = end):
    //   0 ──── shape holds ── swells ── DUST ── gathers ── shape holds ──── 1
    // style 'cloud': the previous look (a dense directional cloud).
    transition: {
      style: 'disperse',
      stagger: 0.12, // small per-particle spread in time, so the dust doesn't move as one block
      // (2026-11-23, the user: the dispersal started only once the content had
      //  left the screen — measured, the shape first visibly dissolved with
      //  17–29% of the screen still content, the hero's only after it had
      //  gone. Now a gentler curve over the whole morph (was [0.1, 0.95], sin³)
      //  with the triggers below: it starts dissolving as the old content is
      //  half out and has re-formed as the new content is half in.)
      disperseWindow: [0, 1], // part of the transition used by swell → dust → gather
      dispersePower: 1.5, // higher = the shapes hold longer and the dust moment is shorter (usta.agency ≈ 3)
      swapWindow: [0.38, 0.62], // while dusty (≈ 80% dissolved or more), particles switch from the old model to the new one
      disperseExpand: [4.2, 5.8], // (usta.agency: the object swells ~6× from its centre) // EXTRA swell at full dispersal: each particle ends up (1 + this)× = 2.5–5× further from the centre ([0, 0] = no swell)…
      disperseSpread: 1.0, // …plus random scatter of up to this share of HALF the screen (each axis: the dust fills the whole screen, like usta.agency; was 0.25)
      disperseDepth: 0.35, // 0..1 spread toward / away from you (low = no particles flying through the lens)
      disperseNoise: 0.6, // organic swirl of the dust (world units)
      disperseSize: 1.6, // dot size × this while dust (was 0.85: next to usta.agency the full-screen dust was far too faint)
      disperseAlpha: 1.8, // brightness × this while dust (was 0.7: the full-screen dust has to read as clearly as usta.agency's)
      // share of ALL the dots shown as dust: exactly this many at full dispersal — the shape's other dots fade out
      // (2026-11-23, the user, measured against usta.agency: was 1 = every dot, 2–7× usta's mid-transition
      // density). Desktop 0.25 of 20k ≈ 5,000 dots; a phone's screen is ~¼ the area, so 0.13 of 10k ≈ 1,300
      // (0.25 there was twice desktop's density per area and above usta's on a phone).
      dustShare: isMobile ? 0.13 : 0.25,
      // used by BOTH styles:
      cloudNoiseScale: 0.35, // size of the noise swirls — the disperse dust, the 'cloud' style and the contact outro (higher = smaller, busier)
      cloudNoise: 0.9, // swirl strength of the 'cloud' style and the contact outro (world units)
      // contact outro (both styles):
      outroExpand: 2.6, // contact section: the astronaut swells into a soft cloud behind the email…
      outroAlpha: 0.5, // …at this brightness
      // 'cloud' style only:
      cloudStagger: 0.45, // per-particle spread in time: early particles build the next model while late ones still leave
      cloudExpand: [1.5, 2.5], // each particle's distance from the model centre is multiplied by a random value in this range
      cloudDrift: 0.45, // how far the cloud travels toward the next model (0 = stays put, 1 = all the way)
      cloudAlpha: 0.75, // cloud brightness vs a formed model (keep ≥ 0.6 so it never fades out)
    },
  },

  // ── The "scatter" state: a frustum-shaped volume that fills the screen ──
  scatter: {
    depthNear: 3, // closest scattered particle, in units in front of the camera
    depthFar: 45, // farthest
    depthBias: 1.0, // >1 pushes more particles far away, <1 pulls more close
    overscan: 1.3, // >1 spreads a bit beyond the screen edges so nothing looks cropped
  },

  // ── Dot look: the loading sphere's look, carried onto every particle ──
  // Applies to the section models, the dust between them, the hero's
  // starfield scatter and the ambient dots (not the loading screen's waiting
  // dust or the dot grid). Each section starts from `values` (the user's own
  // sphere numbers) and can override any of them in sections.<id>.look; the
  // ambient dots in ambient.look.
  dotLook: {
    enabled: 1, // 0 = the old look (palette regions, crisp discs, sparkle), 1 = the sphere's
    // Colours: 0 = keep the site's own colours (palette regions, the painted
    // scenes' picture colours, palette stars and ambient dots — the user asked
    // for these back on 2026-11-22), 1 = the sphere's colours by height below
    colorByHeight: 0,
    // colour by height: each model's top half runs from `top` (mid-height) to
    // `cap` (toward its top), some dots in the `accent`, a few in `bottom`;
    // its bottom half is `bottom`, split sharply at the model's middle
    top: SPHERE.topColor,
    cap: SPHERE.capColor,
    capFrom: SPHERE.capFrom,
    accent: SPHERE.yellowColor,
    accentShare: SPHERE.yellowShare,
    cross: SPHERE.whiteShare,
    bottom: SPHERE.bottomColor,
    values: LOOK_VALUES,
  },

  // ── Fine dot background (a full-screen dot grid behind everything) ──
  // A very fine, faint grid of dots fixed to the screen. Each dot's brightness
  // is random and re-rolls many times a second, like faint static — the
  // black never looks flat. Measured on the reference: ~3.4 CSS px apart on a
  // retina screen, brightness up to ~11% (brighter toward the centre).
  dotGrid: {
    enabled: true,
    pitch: 3.4, // CSS px between dots
    minPitch: 5, // …but at least this many DEVICE px (non-retina screens: no moiré)
    dotSize: 0.42, // dot diameter as a share of the pitch
    brightness: 0.12, // max brightness of a dot (0..1) — keep it faint
    flicker: 1, // 0 = still random pattern, 1 = every dot re-rolls its brightness
    flickerFps: 30, // how often the pattern re-rolls (per second)
    vignette: 0.45, // 0..1: dots fade toward the screen edges by this much
    fadeIn: 2.5, // seconds to fade in once the hero appears
  },

  // ── Light that fades with depth (drawn by the dot grid: src/scene/DotGrid.js) ──
  // A faint glow from the top edge that darkens and shortens as the page dives.
  // Any key left out falls back to DEPTH_LIGHT_DEFAULTS in DotGrid.js.
  depthLight: {
    enabled: true,
    depth: 0, // starting depth until setDepth() is called (0 = surface … 1 = abyss)
    stops: [BLUES.pale, BLUES.main, BLUES.deep, '#000000'], // pale blue → #2875C8 → navy → black (blended in Oklab; was ice cyan → teal → navy)
    darkAt: 0.85, // depth at which the light has faded to black
    // (stronger 2026-11-24 at the user's ask — it was 0.08 / [0.85, 0.3] /
    //  [1.3, 0.6], so faint it read as missing behind the hero)
    peak: 0.18, // brightest channel at the top centre at the surface (≈ 46/255)
    reach: [1.05, 0.3], // how far down it reaches, in screen heights: surface → abyss (or one number)
    width: [1.45, 0.6], // half-width in screen heights: surface → abyss (or one number)
    tailShift: 0.35, // how much deeper the colour is where the glow fades out
    dotLift: 0.35, // dots under the brightest light are up to this much brighter
    grain: 0.15, // still grain, as a share of the light's brightness
    ease: 0.8, // seconds to settle on a new depth
  },

  // ── Sonar pulse (Testimonials): rings of light run out through the sonar rings ──
  // Timing is read by src/scroll/SonarPulse.js, the look by ParticleSystem.js.
  // Distances are shares of the model radius (1 = outer ring).
  sonarPulse: {
    pulses: 3, // one per testimonial…
    gap: 0.45, // …this many seconds apart
    formed: 0.1, // only fire once the scroll morph is this close to the rings' shape…
    settle: 0.15, // …and has stayed there this long (s), so scrolling straight past doesn't fire it
    cooldown: 3, // seconds before the pulses can play again
    speed: 0.6, // how fast a pulse travels outward (model radii per second)
    width: 0.075, // thickness of the pulse ring
    life: 2.4, // seconds a pulse lives
    lift: 0.03, // how far the passing pulse lifts the dots toward you
    size: 1.2, // CSS px added to the dots on the crest
    brightness: 1.4, // extra brightness on the crest (× 1 + this)
    whiten: 0.35, // how much the pulse whitens the dots it passes
    stillLife: 1.6, // reduced motion: one still swell (no movement) this long…
    stillBrightness: 0.3, // …this bright
  },

  // ── Cursor wake: a short trail behind a FAST cursor (desktop, not reduced motion) ──
  // radius / push are × the lens radius; keep push ≤ 0.1 so it never competes with the lens
  wake: {
    enabled: true,
    minSpeed: 1200, // CSS px per second before any wake appears…
    fullSpeed: 2800, // …and the speed at which it's strongest
    radius: 0.45, // each stamp's reach
    push: 0.09, // how far the dots part
    lift: 0.3, // near a stamp's centre the push turns toward you
    heal: 0.9, // seconds for the gap to close again
  },

  // ── Floating cards (src/site/floatCards.js) ──
  // Every card tilts, rolls and shrinks with its position on screen:
  // p 0 = its top at the bottom edge, 0.5 = centred, 1 = its bottom at the top.
  floatCards: {
    minWidth: 768, // px: narrower screens keep the cards flat
    rotate: [-5.25, 3.44], // tilt (deg) entering / leaving; 0 at the centre
    rotateX: [-20, 20], // 3D roll (deg): bottom edge away entering, top edge away leaving
    scale: 0.8, // size entering / leaving…
    hold: [0.4, 0.6], // …full size between these progresses
    perspective: 1200, // px: depth of the roll
  },

  // ── Ambient particles: loose dots floating around the scene (like the reference) ──
  // Not part of any model: clearly visible crisp dots in the palette colours,
  // each wobbling on its own loop. The cloud slowly turns as you scroll and
  // the cursor lens pushes them too. (Replaces the old tiny, faint starfield.)
  ambient: {
    count: isMobile ? 900 : 2000,
    center: [0, 0, -1], // the cloud's centre (world units; the models sit around z 0 … -8)
    radius: 16, // most dots fill a sphere this big around the models…
    farShare: 0.3, // …and this share sits far away as tiny specks (depth)…
    farRadius: [22, 60], // …between these distances from the centre
    size: isMobile ? PARTICLE_SIZE_MOBILE : PARTICLE_SIZE, // CSS px at the models' distance — the SAME dots as the models (nearer bigger, farther smaller)
    sizeRange: [0.7, 1.3], // random size per dot × size (same as particles.sizeRange)…
    bigShare: 0.05, // …and a few bigger ones (same as the models)
    bigRange: [1.7, 2.4],
    maxSize: 6, // CSS px — dots right in front of the camera stay dots
    minSize: 1.5, // DEVICE px — far specks never vanish
    refDepth: 14, // the models' usual distance from the camera (dots there are drawn at `size`)
    alpha: 1, // overall brightness (each dot also gets a random 35–100%)
    wobble: 0.3, // how far each dot wobbles on its own loop (world units; 0 = still)
    twinkle: 1, // size + brightness pulse (0 = steady)
    fog: [22, 70], // dots fade out between these distances from the camera…
    nearFade: 3, // …and when closer than this (no big blobs on the lens)
    scrollTurns: 1, // how many full turns the cloud makes over the whole page scroll
    look: {}, // any of LOOK_VALUES, for the ambient dots only (size, twinkle, softness, brightness…)
  },

  // ── Loading screen + hero entrance ──
  // The site's own loading screen (Sid logo + 0–100% counter, src/site/loader.js)
  // runs first; as it wipes away, the dust gathers into the hero scene.
  intro: {
    heroGrace: 1.2, // seconds to keep waiting for the hero picture after the loading screen (then the procedural berg forms)
    growDelay: 0.65, // seconds after the loading screen starts wiping away before the hero scene appears (a dark beat)
    formDuration: 1.6, // seconds for the hero scene to grow out of its centre to full size
    peekGrow: 0.3, // its size in the loading screen's glimpse (from 50%, inside the ring: src/site/loader.js), 1 = full
    peekLit: 0.6, // …and its brightness there (it is faint while small otherwise), 1 = full
    textDelay: 1.1, // seconds into that growth before the headline starts to rise
    headerDelay: 0.6, // …and the nav after the headline has started
    heroSwapDuration: 1.5, // procedural berg → the hero picture, if it arrives late
    // The waiting dust (hidden under the loading screen, visible as it fades)
    parkedAlpha: 0.12, // brightness of the waiting dust
    parkedParticles: isMobile ? 7000 : 16000, // how many particles show as dust (the rest stay hidden)
    dustSize: 1.6, // CSS px of the dust dots
    dustAlpha: 0.66, // opacity of the dust dots
    dustCore: 0.55, // dust dots are soft: solid core = inner 55%, then a fade (model dots are crisp)
    ambientAlpha: 0.35, // ambient particles are dimmed until the hero forms
  },

  // ── Model loading ──
  loading: {
    // Set true if your .glb files are Draco-compressed: the decoder is then
    // fetched before the loading screen starts. (Auto-detected either way.)
    preloadDraco: false,
  },

  // ── Optional tint for a shape (a section's style.tint, 0..1): this colour range
  //    is blended into its palette shading. Unused by default. ──
  logoTint: { deep: '#542087', light: '#9A62DA' },

  // ── Model lighting ──
  // Colour comes in REGIONS on each model: soft noise patches (plus a gentle
  // gradient across the model) blend between the palette's orange and blue,
  // with ~15% near-white highlight dots mixed in. The key light only changes
  // brightness (lit side brighter), so the orange and blue areas stay distinct.
  shading: {
    lightDirection: [-0.7, 0.65, 0.12], // where the key light comes from (x right, y up, z toward you)
    regionScale: 0.8, // size of the orange / blue areas — lower = bigger areas (0.8 → every model always shows both colours)
    regionGradient: 0.35, // gentle gradient along the model's height (0 = noise only)
    regionSoftness: 0.15, // how soft the border between orange and blue areas is
    regionDrift: 0.06, // how fast the colour areas slowly flow over the model (0 = fixed)
    saturation: 1, // colour richness: 1 = palette as is (2026-11-23: was 0.85 — #2875C8 has to read as blue, not grey)
    glow: 1.6, // overall brightness of the model dots (1 = as is)
    regionBias: -0.35, // > 0 = more light blue, < 0 = more #2875C8
    whiteShare: 0.2, // share of near-white highlight dots — the 'shine' (was 0.3: blue + white, blue leading)
    colorJitter: 0.15, // small per-dot brightness variation (±)
    warmHighlight: '#FFFFFF', // a few hot spots facing the light glow white…
    coolHighlight: BLUES.pale, // …or pale blue, in blue areas
    shadowBrightness: 0.75, // brightness of dots facing away from the light (0..1; was 0.45 → too dark)
    dotBrightness: [0.7, 1.0], // each dot gets a random brightness in this range (was 0.3–1 → many dots too faint)
  },

  // ── Colour palette (shared by particles + stars) ──
  // (2026-11-23, the user: blue #2875C8 and white, with the blues next to
  //  them, on the loader and every screen — was sand / icy blue / ice white)
  palette: {
    // Each entry: base colour + share of particles (shares should add to 1).
    // The order matters for the model shading: [0] = its lighter areas,
    // [1] = its main colour, [2] = the near-white highlight dots.
    colors: [
      // (the site's blue scale: src/theme/blues.js)
      { hex: BLUES.light, weight: 0.25 }, // light blue #7FB0E8 (next to #2875C8)
      { hex: BLUES.main, weight: 0.5 }, // THE blue #2875C8
      { hex: BLUES.white, weight: 0.25 }, // white #F2F7FD (a breath of blue)
    ],
    // Small random variation applied to every particle (HSL offsets)
    jitter: { h: 0.015, s: 0.1, l: 0.1 },
    // Pictures (the painted hero and the cyclist) keep their own light and
    // shade but are drawn in these: dark parts in `dark`, bright parts in
    // `light`, the blues in between (remap 0 = the pictures' own colours)
    // whiteFrom: brightness (0..1) where a pixel starts turning white — only
    // the brightest parts are white, the rest stays blue
    picture: { dark: BLUES.main, light: '#FFFFFF', remap: 1, whiteFrom: 0.7 },
  },

  // ── Cursor lens: a magnifying glass over the particles (like the reference) ──
  // Dots near the cursor swell toward you, spread a little outward and grow,
  // so the area under the cursor bulges and glows. It follows the cursor
  // lazily and stays on during scroll transitions (stronger on the dust).
  lens: {
    enabled: !isTouch,
    radius: LENS_RADIUS, // share of the screen height (converted to world units at the model's depth every frame)
    sizeBoost: LENS_SIZE, // CSS px added to dots right under the cursor, fading to 0 at the radius
    push: 0.22, // how far dots right under the cursor move, as a share of the radius (2026-11-23: parts them like usta.agency — the cursor's circle about half as dense; was 0.125)
    lift: 0.1, // how much the push points toward you: at (lift × radius) from the centre it's 45° (0 = all outward; was 0.25 — toward you only made them look bigger)
    dustPush: -0.8, // while the particles are dust between models the push is (1 + this)× the shapes' (2026-11-23, the user, after usta.agency: its scatter barely parts under the cursor — measured, the dust there stays as dense as without it — so a faint 0.2×; was 2, a 3× push that cleared a big hole)
    followSpeed: 4, // how quickly the lens catches up with the cursor (per second — lower = lazier)
    fadeTime: 0.3, // seconds to fade in/out (cursor leaves the window, loading screen)
  },

  // ── Custom cursor (like the reference) ──
  // A white dot that INVERTS whatever is under it (mix-blend-mode: difference)
  // and grows into a big inverting circle over links, plus a faint disc that
  // trails behind it inside the 3D scene (behind the text, over the particles).
  cursor: {
    enabled: !isTouch,
    dotSize: 16, // px — the dot, glued to the mouse
    hoverSize: 100, // px — the dot grows to this over links / buttons…
    // …or to the element's own data-cursor="400" value (logo 400, small icons 60)
    sizeSpeed: 10, // how fast it grows / shrinks (per second — higher = snappier)
    disc: {
      size: 0.079, // diameter as a share of the screen height (≈ 79px on a 1000px-tall window)
      opacity: 0.15, // faint white
      followSpeed: 6, // how quickly it catches up with the dot (per second — lower = lazier trail)
      scaleSpeed: 10, // how fast it shrinks away over links and grows back
    },
  },

  // ── Smooth scroll ──
  scroll: {
    smooth: !prefersReducedMotion,
    lerp: 0.1, // Lenis smoothing (lower = floatier): the cards keep drifting ~0.7 s after the wheel stops
    wheelMultiplier: 1,
    // The particles follow the scroll with this much lag (seconds), so a
    // transition keeps flowing for a moment after you stop scrolling —
    // smooth even with a jerky mouse wheel (like GSAP's scrub). 0 = locked.
    morphLag: 0.8, // (usta.agency: GSAP scrub 1 — the dots trail the scroll a little; 2026-11-23: 1.2 → 0.8, the user found the dispersal late)
  },

  // ── Models: file to load + procedural fallback type ──
  // `url` is optional: shapes without one are procedural by design (no request).
  models: {
    // The hero, "launch from the sea": a rocket's exhaust plume rising off a
    // sea of flowing lines and arcing over the headline to the rocket. A
    // picture painted for the particles (opacity = dot density) in the site's
    // slate-teal / ice tones — scripts/paint-hero-launch.py makes both
    // versions; every particle takes its pixel's colour. Flat (depth 0: no
    // relief, which also keeps the sampling fast at this size), no outline
    // rim, sparkles kept (despeckle 0). The procedural berg stands in if
    // the picture can't load.
    launch: {
      // (url, image, flow and rocket come from HERO_PICTURES, for this screen: useHeroPicture)
      fallback: 'iceberg',
      allDots: true, // sampled with particles.sceneCount dots (a scene needs the density)
    },
    waterSurface: { fallback: 'waterSurface' },
    bubbles: { fallback: 'bubbles' },
    // The About section's scene: a cyclist coming apart into dust behind
    // (scripts/make-about-cyclist.py, from the cyclist reference picture). A picture like the other painted
    // scenes, but with the usual number of dots; the rider and the bike are
    // given some thickness so the mouse's turn shows a body, not a card. The
    // procedural berg stands in until it arrives.
    cyclist: {
      url: '/assets/about-cyclist.webp',
      fallback: 'submergedBerg',
      image: {
        // (2026-11-24: alphaPower 4 → 6 and outline 4 → 2 — the dots gather on the
        //  rider, arm and front wheel instead of the dust; volume 0.07 → 0.025 so
        //  the mouse's turn no longer smears the thin bike lines)
        crop: [0, 0, 1, 1], resolution: 1100, alphaPower: 6, despeckle: 0, depth: 0, backShare: 0, rim: 0, outline: 2, outlineWidth: 0.004, colorBoost: 1.6, minBrightness: 0.3,
        scene: { horizon: 0.99, ground: 0, stand: 0.99, volume: 0.025 },
      },
    },
    sonarRings: { fallback: 'sonarRings' },
    // The contact section's model: the SID logo, extruded into a 3D badge,
    // floating above "Let's have a word?". Three slabs stand in while it loads.
    logo: {
      url: '/models/sid-logo.svg',
      fallback: 'sidLogo',
      svg: { depth: 0.17, bevel: 0.025, bevelSegments: 3, curveSegments: 16, shares: [0.42, 0.55, 0.03] }, // more dots on the outlines (sides), so the cuts between the letters are traced
    },
  },
  // Every model is centred and scaled so its largest side equals this
  // (world units) before the per-section layout scale is applied.
  modelFitSize: 4,

  // ── Scroll choreography: where each model sits in each section ──
  // The page descends like the site's copy: above the surface → at the
  // waterline → beneath the surface → soundings → contact.
  // x / y are FRACTIONS OF THE SCREEN at the model's depth:
  //   x: -1 = left edge, 0 = centre, 1 = right edge  (y: -1 bottom … 1 top)
  // z: depth in world units (negative = further away)
  // width: the model's width as a share of the viewport width
  // maxHeight: …but never taller than this share of the viewport height
  //   (both measured from the model itself, so your own model fits the same way)
  // scale: an extra multiplier on top (1 = exactly the width above)
  // rx / ry / rz: tilt in radians · alpha: opacity
  // spin: idle spin speed (rad/s) · scrollSpin: extra turn while scrolling the section
  // anchor: { selector, crop } — x / y / width are measured from that element
  //   instead (at the top of the page), so the model sits exactly where the
  //   element is laid out; crop picks the part of the element the model covers.
  //   { follow: true, selector } — the model stays on that element as the page scrolls.
  // camera: [x, y, z] camera position while this section is active
  // portrait: overrides used on tall/narrow screens (phones)
  // style: { source } — 1 = the model's own (image) colours, 0 = palette shading;
  //   { flow: 1 } — the model's flow (models.<name>.flow) streams its dots;
  //   { calm: 1 } — hardly any idle wobble (thin painted lines stay crisp)
  // look: any of LOOK_VALUES, for this section only (e.g. { bandStrength: 0 })
  sections: {
    hero: {
      shape: 'launch',
      camera: [0, 0, 14],
      // Sits exactly where the .hero-launch picture is laid out (the whole
      // hero, behind the copy); it faces you and only turns a little with the
      // mouse. No spin on scroll: the scene is flat.
      layout: { x: 0, y: -0.38, z: 0, rx: 0.06, ry: 0, rz: 0, width: 0.5, maxHeight: 0.5, scale: 1, alpha: 1, spin: 0 },
      anchor: { selector: '.hero-launch', crop: [0, 0, 1, 1] },
      scrollSpin: 0,
      // a wide painted scene: the mouse turns it less than a compact model (× camera.swing.angle),
      // so its far edge never swings into view — its depth still shows
      swing: 0.5,
      // flow: the plume and the sea stream (models.launch.flow)
      // (dotSize: a flat scene has no near side for the perspective to enlarge, so its dots are drawn bigger)
      // (a flat painted scene: no perspective to enlarge its front, and its faint
      //  small dots spread thin — so a few more, slightly bigger dots)
      // (depth 0.5: a painted scene's depth is only its stage, so the cue stays gentle)
      style: { source: 1, sparkle: 0.6, flow: 1, dotSize: 1.3, share: 0.55, depth: 0.5 },
    },
    work: {
      shape: 'waterSurface',
      camera: [0, 0.3, 15],
      // "Above the surface": a wide, faint sea below the floating project cards
      // (no idle spin: the oval sheet would slowly turn to its narrow side; it's
      // flat, so `width` sizes it — maxHeight is measured before the tilt)
      // high and wide: the stacked cards cover the middle, so the sea shows
      // above them and in the side margins
      layout: { x: 0, y: 0.25, z: -4, rx: 0.4, ry: 0, rz: 0, width: 1.5, maxHeight: 0.9, scale: 1, alpha: 0.85, spin: 0 },
      scrollSpin: 0.15,
      // a flat sheet seen at an angle: the sphere's thinning toward the middle
      // would cut an empty strip across it
      look: { bandStrength: 0 },
      // 2026-12-07: dots the hero's size (as on Highlights): smaller, gentler depth
      style: { dotSize: 0.8, depth: 0.5 },
      portrait: { y: -0.6, width: 1.7 },
    },
    highlights: {
      shape: 'bubbles',
      camera: [0, 0, 14],
      // "At the waterline": bubbles rising on the right, clear of the heading
      // (which runs across the left ~60%) and behind the bento tiles below it
      layout: { x: 0.62, y: 0.05, z: -6, rx: 0, ry: 0, rz: 0, width: 0.3, maxHeight: 0.95, scale: 1, alpha: 0.75, spin: 0.05 },
      // rim: each bubble's border traced brighter, its face dimmer — hollow spheres
      // (2026-11-24, the user: the forms were barely visible. Fine shapes need
      //  all their dots (share 1, not the page's 0.3), no thinned band across
      //  their middle (bandStrength 0), and little wander (calm, jitter) — the
      //  same for the cyclist and the sonar rings below)
      // 2026-12-07, the user: too dense, dots too big next to the hero's. share 1 → 0.45,
      // dotSize 0.8 and depth 0.5 (the hero's: no big near-side dots), rim 1.3 → 0.5
      // (the rim also enlarged the outline dots)
      style: { rim: 0.5, share: 0.45, calm: 0.6, dotSize: 0.8, depth: 0.5 },
      look: { bandStrength: 0, jitter: 0.01, dimSpread: 0.25 },
      scrollSpin: 0.3,
      // phones: the heading fills the width, so the column sits faint to the right
      portrait: { x: 0.55, width: 0.5, maxHeight: 0.8, alpha: 0.3 },
    },
    about: {
      shape: 'cyclist',
      camera: [0, -0.3, 15],
      // A cyclist riding through, deep behind the heading and the cards,
      // shedding dust behind — a backdrop like every other section's model
      // (a flat picture: no idle spin, and only a slight turn as it scrolls past)
      // (sized by height so the whole rider fits on screen, with room to spare)
      layout: { x: 0.06, y: 0, z: -8, rx: 0, ry: 0, rz: 0, width: 2, maxHeight: 0.88, scale: 1, alpha: 1, spin: 0 },
      scrollSpin: 0.12,
      // (depth 0.3: a flat picture's depth is random stage jitter — a strong
      //  cue would just dim half the rider; its outline does the defining)
      // 2026-12-07: share 1 → 0.5 and dotSize 1.25 → 0.8 (the user: match the hero's dots)
      style: { source: 1, sparkle: 0.6, calm: 0.8, share: 0.5, dotSize: tallHero ? 0.75 : 0.8, depth: 0.3 },
      look: { bandStrength: 0, jitter: 0, dimSpread: 0.25 },
      portrait: { x: 0.05, y: 0, width: 1.25, maxHeight: 0.8 },
    },
    soundings: {
      shape: 'sonarRings',
      camera: [0, 0, 14],
      // "Soundings": sonar pulses spreading out behind the testimonials
      // tilted toward you so the flat rings read as ellipses; spin stays
      // positive (the sweep's bright leading edge is built for it). The centre
      // (emitter + sweep, the brightest part) sits low, behind the quote cards,
      // so the heading above stays clear; the outer rings spread round them.
      layout: { x: 0, y: -0.32, z: -6, rx: 0.62, ry: 0, rz: 0, width: 0.75, maxHeight: 0.85, scale: 1, alpha: 0.75, spin: 0.3 },
      scrollSpin: 0.6,
      // flat rings: no thinning toward the middle (it would empty the emitter and the inner rings)
      look: { bandStrength: 0, jitter: 0.01, dimSpread: 0.25 },
      // 2026-12-07: share 1 → 0.45, dots the hero's size (too dense and big)
      style: { share: 0.45, calm: 0.6, dotSize: 0.8, depth: 0.5 },
      portrait: { y: -0.12, width: 1.2 },
    },
    contact: {
      shape: 'logo',
      camera: [0, 0, 14.5],
      // The SID logo in 3D, centred in the gap between the testimonials and
      // "Let's have a word?" once the page is scrolled to the end
      // (Choreography._anchorEnd), turned slightly so its depth shows.
      layout: { x: 0, y: 0.55, z: -2, rx: 0.06, ry: -0.12, rz: 0, width: 0.16, maxHeight: 0.2, scale: 1, alpha: 0.85, spin: 0 },
      scrollSpin: 0.25,
      // the same dots as every other section; a small model with thin cuts
      // between the letters, so it shows fewer of them and keeps them still
      // (calm: the idle wobble would smear the cuts)
      style: { sparkle: 0.35, share: 0.4, calm: 1, rim: 0.4, dotSize: 0.8, depth: 0.5 }, // 2026-12-07: share 0.5 → 0.4 and hero-sized dots (too dense and big). rim: the letters' side walls a little brighter than their faces
      // phone: upright phones have no such gap at the end of the page, so the
      // logo sits in the empty stretch before the panel and scrolls with it
      anchor: { at: 'end', selector: '#soundings .testimonial-grid', below: '#contact .closing-panel', phone: '#gap-contact' },
      portrait: { width: 0.4, maxHeight: 0.2 },
    },

  },

  // ── When each transition happens (GSAP ScrollTrigger start/end) ──
  // [trigger element, start, end]. "top 90%" = when the trigger's top edge
  // reaches 90% down the screen (values above 100% = still below the screen).
  // The morph is read from the scroll position every frame (then eased by
  // scroll.morphLag), so scrolling back up always rebuilds each shape.
  //   morph:    current model → dust → next model
  transitions: [
    // Each morph runs while the empty space before a section (.particle-gap,
    // index.html) scrolls through: it starts dissolving as the gap rises into
    // view (the old section's content leaving), is full-screen dust while
    // the gap fills the screen, and is whole again as the next section's
    // content comes up — slow, like usta.agency (~1.6 screens of scroll each).
    // (2026-11-23: timed so the shape is ~10% dissolved as the old section's
    //  content is half off the screen, full dust as the gap fills it, and
    //  ~90% re-formed as the next section's content is half on — with the
    //  curve above; see transition.disperseWindow)
    // (the hero's content ends well above its section's bottom edge, so its
    //  morph starts as the gap enters the screen)
    // (clamp: on tall screens the gap already shows below the hero at the top of
    //  the page; without it the hero would start out partly dissolved there)
    { morph: ['#gap-work', 'clamp(top 100%)', 'bottom 25%'] },
    { morph: ['#gap-highlights', 'top 88%', 'bottom 12%'] },
    { morph: ['#gap-about', 'top 88%', 'bottom 12%'] },
    { morph: ['#gap-soundings', 'top 88%', 'bottom 12%'] },
    // the last section can't scroll all the way up: its end is clamped to the
    // bottom of the page (Choreography)
    // (contact starts later, 'top 55%' (was 88%): the page ends too soon for the
    //  usual window, so the rings were never whole — this morph began before
    //  the testimonials morph had finished)
    // (upright phones: the logo shows in the gap itself, on its way past — the
    //  page ends with no room for it — so there it has to form earlier)
    { morph: ['#gap-contact', 'top 55%', 'bottom 12%'], phone: ['#gap-contact', 'top 100%', 'bottom 68%'] },
  ],

  // Debug helpers
  debug: isDebug,
}

useHeroPicture()

// Reduced motion: fewer moving parts, calmer motion
if (prefersReducedMotion) {
  // nothing moves on its own: shapes only change as you scroll
  config.particles.drift.amplitude = 0
  config.particles.turbulence *= 0.3
  config.ambient.wobble = 0
  config.ambient.twinkle = 0
  config.ambient.scrollTurns *= 0.3
  config.particles.scatterTwinkle = 0
  config.particles.sparkle.size = 0
  config.particles.sparkle.alpha = 0
  config.dotLook.values = { ...config.dotLook.values, twinkle: 0, jitter: 0 }
  config.shading.regionDrift = 0
  config.dotGrid.flicker = 0
  // calmer scroll transitions: the dust swells and spreads much less
  const tr = config.particles.transition
  tr.disperseExpand = tr.disperseExpand.map((v) => v * 0.3)
  tr.disperseSpread *= 0.3
  tr.disperseNoise *= 0.3
}
