import * as THREE from 'three'
import { EffectComposer, RenderPass, EffectPass, BloomEffect, Effect, BlendFunction } from 'postprocessing'
import { WarpField, WARP_SPEEDS } from './warpField.js'
import { BLUES, glslVec3Linear } from '../theme/blues.js'

/**
 * The opening's WebGL part (loaded on demand by ringBurst.js): its own small
 * transparent canvas over the page, drawing
 *   1. (optional) the warp starfield (warpField.js, after the user's
 *      2026-11-23 reference; it replaced the dotted sphere, dotSphere.js):
 *      stars stream out of the centre at warp speed behind the counter and,
 *      as the ring opens, speed up into it in one smooth motion —
 *      drawn last, over the effects, so it never blooms,
 *   2. the REVEAL — a full-screen shader (postprocessing Effect) that covers
 *      the screen in the page colour and opens a hole from the centre whose
 *      rim is roughed up by a scrolling noise texture and burns bright, after
 *      the transition shader on shopify.com/editions/winter2026 (a radial
 *      threshold + noise, the pixels at the threshold multiplied up),
 *   3. bloom (postprocessing BloomEffect, mipmap blur) on top, so the rim
 *      glows like the reference recording.
 * The canvas is transparent where the hole is (premultiplied alpha), so the
 * real page shows through and the glow ADDS light over it.
 */

const TAU = Math.PI * 2
// the starfield's pace: it eases up to warp speed over WARP_IN seconds,
// holds it, and speeds up again (WARP_SPEEDS.rush) as the ring opens — no
// slowing down in between (the user: one smooth move from the warp to the page)
const WARP_IN = 0.45
// The peek (2026-11-23, the user: from 50% a glimpse of the hero inside the
// ring, growing until it opens at 99%): before the burst the loader can open
// a small hole (peek 0..1), at most PEEK_R across (radius, × the screen
// height), the page behind it softly blurred (PEEK_BLUR px) — the blur
// clears as the ring bursts open.
const PEEK_R = 0.24
const PEEK_BLUR = 3

// ── noise texture: tileable fractal value noise, made once (no file to load) ──
function makeNoise(size = 256) {
  const data = new Uint8Array(size * size * 4)
  const octaves = [
    [8, 0.5],
    [16, 0.28],
    [32, 0.14],
    [64, 0.08],
  ]
  const grids = octaves.map(([n]) => Float32Array.from({ length: n * n }, () => Math.random()))
  const smooth = (t) => t * t * (3 - 2 * t)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0
      octaves.forEach(([n, amp], k) => {
        const g = grids[k]
        const fx = (x / size) * n
        const fy = (y / size) * n
        const x0 = Math.floor(fx) % n
        const y0 = Math.floor(fy) % n
        const x1 = (x0 + 1) % n
        const y1 = (y0 + 1) % n
        const tx = smooth(fx - Math.floor(fx))
        const ty = smooth(fy - Math.floor(fy))
        const a = g[y0 * n + x0] + (g[y0 * n + x1] - g[y0 * n + x0]) * tx
        const b = g[y1 * n + x0] + (g[y1 * n + x1] - g[y1 * n + x0]) * tx
        v += (a + (b - a) * ty) * amp
      })
      const i = (y * size + x) * 4
      const c = Math.round(Math.min(1, v) * 255)
      data[i] = data[i + 1] = data[i + 2] = c
      data[i + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

// ── the reveal: cover colour with a burning hole ──
const revealFrag = /* glsl */ `
uniform sampler2D tNoise;
uniform float uProgress; // the burst: 0 = not started … 1 = hole past the corners
uniform float uRadius;   // the hole's radius (× the screen height): the peek, then the burst
uniform float uTime;
uniform float uAspect;
uniform vec3 uCover;     // the page background colour
uniform vec2 uCenter;    // where the hole opens (uv)

float sn(vec2 p) { return texture2D(tNoise, p).r * 2.0 - 1.0; }

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 p = (uv - uCenter) * vec2(uAspect, 1.0);
  float d = length(p);
  // the rim: a radial threshold roughed up by two layers of scrolling noise
  // (big slow lobes + fast fine crackle), like the reference's electric loop
  float lobes = sn(p * 0.55 + vec2(uTime * 0.035, -uTime * 0.02));
  float crackle = sn(p * 2.6 - vec2(uTime * 0.11, uTime * 0.07));
  // (a small peek hole gets less of the lobes, so it stays a rounded opening)
  float thr = d + lobes * mix(0.09, 0.05, uProgress) * min(1.0, uRadius / 0.3) + crackle * 0.022;
  float edge = uRadius - thr; // > 0 = opened
  float aa = fwidth(edge) * 1.5 + 1e-4;
  // (step: before the burst the noise could push thr below 0 at the very
  //  centre and open a pinhole; nothing opens until the ring starts)
  // (softened 2026-11-24 after shopify.com/editions/winter2026 again: there
  //  the page fades up out of the dark over a band inside the rim, it isn't
  //  cut out with a crisp edge — so the cover thins over ~2.6% of the height;
  //  1.6% at first, then softer still at the user's ask the same day)
  float feather = 0.026 * min(1.0, uRadius / 0.12);
  float opened = smoothstep(-aa, aa + feather, edge) * step(1e-4, uRadius);

  // the light on the rim: a hot thin core, a blue halo, both flickering
  float live = smoothstep(0.0, 0.03, uRadius) * (1.0 - smoothstep(0.86, 1.0, uProgress));
  float flick = 0.92 + 0.08 * sin(uTime * 23.0 + crackle * 9.0);
  // (2026-11-24, softer: like the Shopify burn the rim isn't lit evenly all
  //  the way round — slow drifting patches flare, the rest stays dim)
  float flare = 0.5 + 0.5 * smoothstep(-0.35, 0.45, sn(p * 0.8 + vec2(17.3 - uTime * 0.04, 5.1 + uTime * 0.03)));
  // The light is ONE-SIDED (2026-11-23, the user, after the 2026-11-18
  // reference: "strong on the inner edge … fade away, soften on the outer
  // edge, like a strong beam of light coming from that thing"): brightest
  // right at the rim's inner edge, a clean cut into the hole, and from there
  // a soft beam that fades out over the cover. Thin and quiet like the
  // reference's line, not the old thick haze on both sides.
  float away = -edge;                            // > 0: out from the rim over the cover, < 0: into the hole
  // (the inner side drops off within a few px — a soft spill, so the edge
  //  reads as light, not a hard cut-out)
  // (2026-11-24, softer — twice, at the user's ask: a wider spill in, a
  //  dimmer, wider line, a lighter beam)
  float inner = exp(-max(-away, 0.0) / 0.009);
  float spread = max(away, 0.0);
  // (2026-11-24 evening, the user: "more blue … brighter, like a strong light
  //  or a wave coming" — same soft widths, but a stronger, bluer beam)
  float core = exp(-spread / 0.0058) * inner * flick * flare * 0.7; // the line
  float halo = exp(-spread / 0.026) * inner * 0.42 * mix(0.6, 1.0, flare); // the beam, fading outward
  float haze = exp(-spread / 0.065) * inner * 0.1;  // its faint far end
  // (the site's blue scale, the same as the particles': src/theme/blues.js —
  //  in linear light: this canvas converts its output to sRGB at the end, so
  //  these come out on screen as exactly the hex; given as sRGB they were
  //  lightened and shifted toward cyan)
  vec3 ice = ${glslVec3Linear(BLUES.pale)};  // pale blue #A9CCF3 (was white, then #CBDFF6)
  vec3 teal = ${glslVec3Linear(BLUES.main)}; // #2875C8 (the name stays)
  vec3 blue = ${glslVec3Linear(BLUES.light)}; // light blue #7FB0E8 (was #5B9BE0)
  // (2026-11-24 evening: the pale core and the dim main blue read greyish —
  //  now the line is a saturated light blue with only a hint of pale, and
  //  the beam is THE blue at full light: #2875C8 pushed brighter in linear
  //  light keeps its hue and lands near #3394F7 on screen)
  vec3 vivid = teal * 1.6;
  vec3 line = mix(blue, ice, 0.3);
  vec3 tint = mix(vivid, blue, 0.15 + 0.2 * lobes);
  vec3 glow = (line * core * 1.15 + tint * (halo + core * 0.45) + vivid * haze) * live;
  // keep the hue on the blue scale: a channel pushed past 1 would clip and
  // turn the blue toward cyan, so the whole colour is scaled back instead
  float glowTop = max(glow.r, max(glow.g, glow.b));
  if (glowTop > 1.0) glow /= glowTop;

  // the cover keeps alpha 1, the hole is transparent (the stars are
  // drawn after this, straight onto the canvas)
  float cover = 1.0 - opened;
  outputColor = vec4(uCover * cover + inputColor.rgb + glow, max(cover, 0.0));
}
`

class RevealEffect extends Effect {
  constructor(noise, cover) {
    super('RevealEffect', revealFrag, {
      blendFunction: BlendFunction.SRC,
      uniforms: new Map([
        ['tNoise', new THREE.Uniform(noise)],
        ['uProgress', new THREE.Uniform(0)],
        ['uRadius', new THREE.Uniform(0)],
        ['uTime', new THREE.Uniform(0)],
        ['uAspect', new THREE.Uniform(1)],
        ['uCover', new THREE.Uniform(new THREE.Color(cover))],
        ['uCenter', new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
      ]),
    })
  }
}

/**
 * @param {HTMLElement} parent
 * @param {{ z?: number, background?: string, fadeIn?: number, stars?: boolean }} o
 *   stars: draw the warp starfield before the burst (the loader turns it on;
 *   without it the ring alone opens the page)
 */
export function createRevealGL(parent, { z = 0, background = '#050505', fadeIn = 0.4, stars: withStars = false } = {}) {
  const canvas = document.createElement('canvas')
  canvas.className = 'ring-burst'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: String(z), pointerEvents: 'none' })

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  const scene = new THREE.Scene() // stays empty: the effects' input
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 50)
  camera.position.set(0, 0, 6)
  // the starfield (its own scene and lens), drawn over the effects so it never blooms
  const stars = withStars ? new WarpField(WarpField.forScreen(window.innerWidth, window.innerHeight)) : null
  if (stars) {
    // The stars live on the COVER only, never inside the opening (2026-11-23,
    // the user: the rushing stars showed through the ring once it formed).
    // The reveal leaves the canvas's alpha at 1 on the cover and 0 in the
    // hole, so each star's light is multiplied by that alpha (soft at the
    // rim, gone inside), and the alpha itself is left as it is.
    const m = stars.material
    m.blendSrc = THREE.DstAlphaFactor
    m.blendDst = THREE.OneFactor
    m.blendSrcAlpha = THREE.ZeroFactor
    m.blendDstAlpha = THREE.OneFactor
  }

  // The peek's blur: a round patch of backdrop blur under the canvas, sized
  // to the hole (the cover hides everything outside it)
  const blur = document.createElement('div')
  blur.setAttribute('aria-hidden', 'true')
  Object.assign(blur.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '0',
    height: '0',
    borderRadius: '50%',
    zIndex: String(z - 1),
    pointerEvents: 'none',
    display: 'none',
  })
  let peekTarget = 0
  let peek = 0
  const centerTarget = new THREE.Vector2(0.5, 0.5)

  const noise = makeNoise()
  const reveal = new RevealEffect(noise, background)
  // (softer since 2026-11-23: a strong bloom turned the blue rim white, and
  //  it spread the glow into the hole too; now a light touch on the line only)
  // (2026-11-24: lower and wider, so the line glows, not glares; that evening,
  //  the user: "more blue, brighter" — the threshold dropped so the BLUE
  //  beam blooms too: blue weighs little in luminance and barely bloomed)
  const bloom = new BloomEffect({ mipmapBlur: true, intensity: 0.6, luminanceThreshold: 0.22, luminanceSmoothing: 0.35, radius: 0.8 })
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType })
  composer.addPass(new RenderPass(scene, camera))
  composer.addPass(new EffectPass(camera, reveal))
  composer.addPass(new EffectPass(camera, bloom))

  const resize = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    composer.setSize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    stars?.resize(w, h, dpr)
    reveal.uniforms.get('uAspect').value = w / h
  }
  resize()
  window.addEventListener('resize', resize)

  const draw = () => {
    composer.render() // cover + ring + bloom, to the canvas
    if (!stars) return
    renderer.autoClear = false
    stars.render(renderer)
    renderer.autoClear = true
  }

  const start = performance.now()
  let burstAt = -1
  let burstDur = 1.6
  let onDone = null
  let dead = false
  let raf = 0
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const clamp01 = (t) => Math.min(1, Math.max(0, t))

  let last = start
  const frame = (now) => {
    if (dead) return
    const t = (now - start) / 1000
    const dt = (now - last) / 1000
    last = now
    const b = burstAt < 0 ? -1 : t - burstAt
    const lead = stars ? 0.15 : 0 // with the stars, the ring opens as they start to rush
    const prog = b < 0 ? 0 : ease(clamp01((b - lead) / (burstDur - lead)))
    // the hole: the peek (eased toward the loader's value), then the burst
    // carries it on from there out past the corners
    const settle = 1 - Math.exp(-Math.max(dt, 0) * 10)
    peek += (peekTarget - peek) * settle
    const aspect = reveal.uniforms.get('uAspect').value
    // (it glides to where it is asked to open; it holds still once bursting)
    const c = reveal.uniforms.get('uCenter').value
    if (b < 0) c.lerp(centerTarget, peek < 0.02 ? 1 : settle)
    // (far enough to clear the furthest corner from wherever it opens
    //  — from the middle that is the old half-diagonal × 1.24 + 0.16)
    const full = Math.hypot(Math.max(c.x, 1 - c.x) * aspect, Math.max(c.y, 1 - c.y)) * 1.24 + 0.16
    // (on a tall screen, a share of its width instead: a phone's glimpse
    //  stays well inside the screen)
    const peekR = PEEK_R * Math.min(1, aspect * 1.25) * peek
    const radius = peekR + (full - peekR) * prog
    reveal.uniforms.get('uRadius').value = radius
    // its blur: on while peeking, cleared over the burst's first part
    const blurPx = PEEK_BLUR * Math.min(1, peek * 3) * (1 - THREE.MathUtils.smoothstep(prog, 0, 0.3))
    if (blurPx > 0.05 && radius > 0.002) {
      const h = window.innerHeight
      const r = (radius + 0.12) * h // a margin for the rim's lobes
      Object.assign(blur.style, {
        display: 'block',
        width: `${2 * r}px`,
        height: `${2 * r}px`,
        transform: `translate(${c.x * window.innerWidth - r}px, ${(1 - c.y) * h - r}px)`,
      })
      blur.style.backdropFilter = blur.style.webkitBackdropFilter = `blur(${blurPx.toFixed(2)}px)`
    } else if (blur.style.display !== 'none') {
      blur.style.display = 'none'
    }
    const appear = fadeIn > 0 ? clamp01(t / fadeIn) : 1

    if (stars) {
      // warp (eased in) → (on the burst) a smooth rush out as the ring opens
      const warp = THREE.MathUtils.smoothstep(t, 0, WARP_IN)
      const rush = b < 0 ? 0 : THREE.MathUtils.smoothstep(b, 0, 0.9)
      stars.setSpeed(WARP_SPEEDS.warp * warp + WARP_SPEEDS.rush * rush)
      stars.setFade(appear * (b < 0 ? 1 : 1 - THREE.MathUtils.smoothstep(b / burstDur, 0.45, 0.9)))
      stars.update(Math.max(dt, 0))
    }
    reveal.uniforms.get('uProgress').value = prog
    reveal.uniforms.get('uTime').value = t
    draw()

    if (b >= burstDur) {
      destroy()
      onDone?.()
      return
    }
    raf = requestAnimationFrame(frame)
  }

  function destroy() {
    if (dead) return
    dead = true
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', resize)
    composer.dispose()
    noise.dispose()
    stars?.dispose()
    renderer.dispose()
    renderer.forceContextLoss?.()
    canvas.remove()
    blur.remove()
  }

  // draw the first frame before the canvas goes in, so it never shows empty
  draw()
  parent.prepend(canvas)
  parent.prepend(blur)
  raf = requestAnimationFrame(frame)

  return {
    canvas,
    burst(duration = 1.6) {
      if (dead) return Promise.resolve()
      burstDur = duration
      burstAt = (performance.now() - start) / 1000
      return new Promise((resolve) => {
        onDone = resolve
        // a hidden tab pauses rAF: never leave the cover up because of that
        window.setTimeout(() => {
          destroy()
          resolve()
        }, duration * 1000 + 1500)
      })
    },
    /** Where the hole opens (uv: 0..1 from the bottom-left); set before the burst. */
    center(x, y) {
      if (burstAt < 0) centerTarget.set(clamp01(x), clamp01(y))
    },
    /** Before the burst: open a small hole, 0 = closed … 1 = PEEK_R. */
    peek(amount) {
      peekTarget = clamp01(amount)
    },
    destroy,
  }
}
