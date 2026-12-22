import * as THREE from 'three'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { config, isMobile, isPhonePortrait, prefersReducedMotion } from '../config.js'

gsap.registerPlugin(ScrollTrigger)

export const SECTION_ORDER = ['hero', 'work', 'highlights', 'about', 'soundings', 'contact']

const smooth = (t) => t * t * (3 - 2 * t)

/** An element's untransformed box in viewport coordinates (top / bottom /
 *  height, like getBoundingClientRect but ignoring CSS transforms). */
function layoutRect(el) {
  let top = 0
  for (let node = el; node; node = node.offsetParent) top += node.offsetTop
  top -= window.scrollY
  return { top, bottom: top + el.offsetHeight, height: el.offsetHeight }
}

/**
 * Connects the page scroll to the 3D scene.
 *
 * Every transition in config.transitions gets a ScrollTrigger. Each frame we
 * read their scroll progress (0 → 1) DIRECTLY — no tweens, no one-shot
 * callbacks — and add them up:
 *   morph   = which model is showing (0 hero … 3 team; 0.5 = halfway between)
 *   section = morph + contact disperse (0 … 4), used to move the camera
 * Because everything is recomputed from the scroll position every frame,
 * scrolling back up always rebuilds each shape exactly, at any speed.
 */
export class Choreography {
  constructor({ camera, particles, ambient, layouts, scroll }) {
    this.camera = camera
    this.particles = particles
    this.ambient = ambient
    this.layouts = layouts // one per shape, same order as the particle shapes
    this.scroll = scroll

    this.sections = SECTION_ORDER.map((id) => ({ id, ...config.sections[id] }))
    this.shapeSections = this.sections.filter((s) => s.shape)

    this.morphTriggers = [] // one ScrollTrigger per model → model transition
    this.disperseTrigger = null // contact outro
    this.spinTriggers = [] // one per section (extra rotation while it scrolls past)
    // Extra scatter / camera offset (the hero entrance starts with the camera
    // at rest, so both stay 0 — kept as hooks for custom intros).
    // grow: the hero entrance — the hero model grows out of its own centre
    // (0 = a point, 1 = full size and brightness)
    // (0 = a point, 1 = full size and brightness); lit: a floor under the
    // brightness while it is small (the loading screen's glimpse, app.js)
    this.intro = { scatter: 0, cameraZ: 0, grow: 1, lit: 0 }
    this.pointer = { x: 0, y: 0 } // -1..1, set by the cursor lens module (camera swing)

    this._camKeys = this.sections.map((s) => new THREE.Vector3().fromArray(s.camera))
    this._camTarget = new THREE.Vector3()
    this._rest = camera.position.clone() // eased camera position WITHOUT the mouse swing
    this._swing = new THREE.Vector3() // eased mouse swing offset
    this._swingTarget = new THREE.Vector3()
    this._lookAt = new THREE.Vector3()
    this._base = this.shapeSections.map(() => ({}))
    this._snap = true // first frame: jump the camera straight to its target
    this.cameraEnabled = true // ?debug=orbit turns this off
    this.section = 0
    this.morph = 0
    this.disperse = 0

    // A model arriving (or changing) changes its proportions → refit sizes.
    particles.onShapeChange = () => this._sizes && this.resize(this._sizes)
    // Anchored models follow their element: web fonts, images and breakpoints
    // move it, and every ScrollTrigger refresh is a moment that might have.
    this._onRefresh = () => this._sizes && this.resize(this._sizes)
    ScrollTrigger.addEventListener('refresh', this._onRefresh)
  }

  /**
   * Create the scroll triggers. Called once the hero intro has finished
   * (scrolling is locked until then). They only MEASURE scroll progress.
   */
  enableScroll() {
    if (this._scrollEnabled) return
    this._scrollEnabled = true
    const make = ([trigger, start, end]) => ScrollTrigger.create({ trigger, start, end })
    // (a transition with its own `phone` window: picked again on every refresh,
    // so turning the phone or resizing the window switches it)
    const makePhone = (usual, phone) => {
      const pick = (i) => () => (isPhonePortrait() ? phone : usual)[i]
      return ScrollTrigger.create({ trigger: usual[0], start: pick(1), end: pick(2) })
    }
    // A morph's end is clamped to the page's last scroll position: on a tall
    // screen the last section can't reach its end line, and the closing shape
    // would otherwise stay half dust forever.
    const clamped = ([trigger, start, end]) => [trigger, start, end.startsWith('clamp(') ? end : `clamp(${end})`]
    for (const t of config.transitions) {
      if (t.morph) this.morphTriggers.push(t.phone ? makePhone(clamped(t.morph), clamped(t.phone)) : make(clamped(t.morph)))
      if (t.disperse) this.disperseTrigger = make(t.disperse)
    }
    this.spinTriggers = this.shapeSections.map((s) => make([`#${s.id}`, 'top bottom', 'bottom top']))
  }

  /**
   * Convert screen-fraction layouts to world units for the current viewport,
   * and size each model from its own measured proportions so it covers
   * `width` of the viewport width (but at most `maxHeight` of its height).
   */
  resize(sizes) {
    this._sizes = sizes
    const aspect = sizes.width / sizes.height
    const portrait = aspect < 0.9
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))

    // Started with the full number of dots and since shrunk to a phone's size:
    // show fewer of them, as a phone that loads the page does (one that grows
    // keeps its own count until the next load).
    this.particles.density = !isMobile && isPhonePortrait() ? 0.45 : 1
    // Upright screens: the hero scene sits under the headline, among the copy,
    // so it starts off with the page instead of sliding over the text.
    this._heroScrolls = portrait

    this._follow = [] // per shape: the element it stays on while the page scrolls (see _anchorFollow)
    this.shapeSections.forEach((s, k) => {
      const l = { ...s.layout, ...(portrait ? s.portrait : null), ...this._anchor(s.anchor, sizes, this.particles.shapes[k], k) }
      const cam = this._camKeys[this.sections.indexOf(s)]
      const dist = cam.z - l.z
      const halfH = dist * tanHalf
      const halfW = halfH * aspect
      const ext = this.particles.extents[k]
      // the scale at which the model is `width` of the screen wide…
      const byWidth = (l.width * 2 * halfW) / ext.width
      // …unless that would make it taller than `maxHeight` of the screen
      const byHeight = (l.maxHeight * 2 * halfH) / ext.height
      const b = this._base[k]
      b.x = cam.x + l.x * halfW
      b.y = cam.y + l.y * halfH
      b.camY = cam.y // (kept for shapes that follow an element: y is redone every frame)
      b.halfH = halfH
      b.z = l.z
      b.rx = l.rx
      b.ry = l.ry
      b.rz = l.rz
      b.scale = Math.min(byWidth, byHeight) * (l.scale ?? 1)
      b.alpha = l.alpha
      b.spin = prefersReducedMotion ? 0 : l.spin // reduced motion: still unless you scroll
      b.scrollSpin = (s.scrollSpin ?? 0) * (prefersReducedMotion ? 0.3 : 1)
    })
  }

  /**
   * A section's `anchor` → { x, y, width, maxHeight } in the layout's screen
   * fractions, measured from where the element sits at the TOP of the page
   * (the hero iceberg replaces the <img> exactly where the page lays it out).
   * `crop` [x0, y0, x1, y1] narrows it to part of the element (fractions).
   * A shape sampled from that very image knows exactly which part of it it
   * covers (`imageRect`), so that wins over the configured crop.
   * Returns null (= use the layout numbers) if the element isn't laid out.
   */
  _anchor(anchor, sizes, shape, k) {
    if (anchor?.follow) return this._anchorFollow(anchor, sizes, shape, k)
    if (anchor?.at === 'end') {
      // (the middle of what the gap leaves free once the logo has formed)
      if (anchor.phone && isPhonePortrait()) {
        const spot = this._anchorFollow({ selector: anchor.phone, crop: [0, 0.3, 1, 0.9] }, sizes, null, k)
        return spot && { y: spot.y }
      }
      return this._anchorEnd(anchor, sizes)
    }
    const el = anchor && document.querySelector(anchor.selector)
    const r = el?.getBoundingClientRect()
    if (!r || !r.width || !r.height) return null
    const [x0, y0, x1, y1] = shape?.imageRect ?? anchor.crop ?? [0, 0, 1, 1]
    const top = r.top + window.scrollY // document position = where it is at scroll 0
    const left = r.left + x0 * r.width
    const right = r.left + x1 * r.width
    const upper = top + y0 * r.height
    const lower = top + y1 * r.height
    return {
      x: ((left + right) / 2 / sizes.width) * 2 - 1,
      y: 1 - ((upper + lower) / 2 / sizes.height) * 2,
      width: (right - left) / sizes.width,
      maxHeight: (lower - upper) / sizes.height,
    }
  }

  /**
   * `anchor: { follow: true, selector }` — the model sits exactly over that
   * element and stays on it as the page scrolls, like a picture in the page
   * (the contact scene above "Let's have a word?"). x, width and height are
   * measured here; y is read every frame (update → _followY), because the
   * element moves with the scroll. A shape sampled from the element's own
   * picture covers `imageRect` of it, as in _anchor. Returns null (= use the
   * layout numbers) if the element isn't laid out.
   */
  _anchorFollow(anchor, sizes, shape, k) {
    const el = document.querySelector(anchor.selector)
    const r = el?.getBoundingClientRect()
    if (!r || !r.width || !r.height) return null
    const [x0, y0, x1, y1] = shape?.imageRect ?? anchor.crop ?? [0, 0, 1, 1]
    this._follow[k] = { el, y0, y1 }
    const left = r.left + x0 * r.width
    const right = r.left + x1 * r.width
    return {
      x: ((left + right) / 2 / sizes.width) * 2 - 1,
      y: this._followY(k, sizes),
      width: (right - left) / sizes.width,
      maxHeight: ((y1 - y0) * r.height) / sizes.height,
    }
  }

  /** Where the element shape k follows is on screen right now (layout y, -1 … 1). */
  _followY(k, sizes = this._sizes) {
    const { el, y0, y1 } = this._follow[k]
    // (the layout box: cheap, and a transform on an ancestor never skews it)
    const r = layoutRect(el)
    return 1 - ((r.top + ((y0 + y1) / 2) * r.height) / sizes.height) * 2
  }

  /**
   * `anchor: { at: 'end', selector, below }` — the last section: centre the
   * model in the gap between `selector`'s bottom and `below`'s top as they
   * sit once the page is scrolled all the way down (any screen height), and
   * fit its height to that gap. Too tight a gap (short screens): it rests
   * faint in the empty right half of the `below` panel instead. Returns
   * null (= use the layout numbers) if either element is missing.
   */
  _anchorEnd(anchor, sizes) {
    const a = document.querySelector(anchor.selector)
    const b = document.querySelector(anchor.below)
    if (!a || !b) return null
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - sizes.height)
    // Layout boxes, not getBoundingClientRect: the floating cards
    // (floatCards.js) scale and roll the panel, which would skew its rect.
    const ra = layoutRect(a)
    const rb = layoutRect(b)
    // Only what's actually on screen counts: below the floating nav, above
    // the bottom edge (on short screens part of the gap is scrolled away).
    const navBottom = document.querySelector('.floating-nav')?.getBoundingClientRect().bottom ?? 0
    const visTop = Math.max(0, navBottom) + 12
    const at = (rect, edge) => rect[edge] + window.scrollY - maxScroll // page-bottom screen position
    const gapTop = Math.max(at(ra, 'bottom'), visTop)
    const gapBot = Math.min(at(rb, 'top'), sizes.height)
    const gap = gapBot - gapTop
    const toY = (px) => 1 - (px / sizes.height) * 2
    if (gap >= 120) return { y: toY((gapTop + gapBot) / 2), maxHeight: Math.min(0.2, (0.8 * gap) / sizes.height) }
    // No room: rest faint in the visible right half of the panel instead
    const panelTop = Math.max(at(rb, 'top'), visTop)
    const panelBot = Math.min(at(rb, 'bottom'), sizes.height)
    if (panelBot - panelTop < 60) return { alpha: 0 }
    return { x: 0.5, y: toY((panelTop + panelBot) / 2), maxHeight: Math.min(0.2, (0.6 * (panelBot - panelTop)) / sizes.height), alpha: 0.35 }
  }

  /** CSS px that one unit of shape k covers at its full layout size. */
  pxPerUnit(k) {
    const b = this._base[k]
    return this._sizes && b.halfH ? (b.scale * this._sizes.height) / (2 * b.halfH) : 1
  }

  /** Jump straight to the current scroll position's shape and camera on the
   *  next frame (after a programmatic jump, e.g. a /work deep link). */
  snap() {
    this._snap = true
  }

  update(elapsed, delta) {
    // ── 1. Scroll progress → morph state (recomputed every frame) ──
    let target = 0
    for (let i = 0; i < this.morphTriggers.length; i++) target += this.morphTriggers[i].progress
    const disperseTarget = this.disperseTrigger ? this.disperseTrigger.progress : 0
    // Follow the scroll with a little lag (config.scroll.morphLag ≈ time to
    // catch up), so a transition keeps flowing for a moment after the wheel
    // stops — like GSAP's `scrub`. It still always heads for the scroll
    // position, so scrolling back up rebuilds every shape.
    const lag = config.scroll.morphLag
    const follow = this._snap || !lag ? 1 : 1 - Math.exp(-delta / (lag / 3))
    let morph = this.morph + (target - this.morph) * follow
    let disperse = this.disperse + (disperseTarget - this.disperse) * follow
    if (Math.abs(target - morph) < 1e-4) morph = target
    if (Math.abs(disperseTarget - disperse) < 1e-4) disperse = disperseTarget
    this.morph = morph
    this.disperse = disperse
    this.particles.state.morph = morph
    this.particles.state.scatter = Math.max(this.intro.scatter, disperse)

    // ── 2. Model layouts (responsive base + scroll-driven rotation) ──
    for (let k = 0; k < this.layouts.length; k++) {
      const b = this._base[k]
      const l = this.layouts[k]
      const spin = this.spinTriggers[k] ? this.spinTriggers[k].progress : 0
      l.x = b.x
      l.y = this._follow?.[k] ? b.camY + this._followY(k) * b.halfH : b.y
      // (up to a point: by then it is dust, which has to keep filling the screen)
      if (k === 0 && this._heroScrolls) {
        const moved = THREE.MathUtils.clamp(window.scrollY / this._sizes.height, 0, 0.3)
        l.y += moved * 2 * b.halfH
      }
      l.z = b.z
      l.rx = b.rx
      l.ry = b.ry + spin * b.scrollSpin
      l.rz = b.rz
      const grow = k === 0 ? this.intro.grow : 1
      l.scale = b.scale * Math.max(grow, 0.001)
      // (faint while small: packed into a point, 20k dots would add up to a white blob)
      l.alpha = b.alpha * Math.min(1, Math.max(grow * grow * 1.4, k === 0 ? this.intro.lit : 0))
      l.spin = b.spin
    }

    // ── 3. Camera: glide between per-section keyframes ──
    this.section = morph + disperse
    const last = this._camKeys.length - 1
    const i0 = Math.min(Math.floor(this.section), last - 1)
    const f = smooth(THREE.MathUtils.clamp(this.section - i0, 0, 1))
    this._camTarget.lerpVectors(this._camKeys[i0], this._camKeys[i0 + 1], f)
    this._camTarget.z += this.intro.cameraZ
    // Frame-rate independent damping: same feel at 60 or 120 fps.
    const k = this._snap ? 1 : 1 - Math.exp(-delta * 4)
    this._rest.lerp(this._camTarget, k)

    // ── 3b. Camera swing (like the reference) ──
    // The camera slides toward the mouse but keeps looking at the model's
    // depth straight ahead — so the whole scene TURNS: at the screen edge by
    // config.camera.swing.angle degrees. (pointer is 0 on touch devices, with
    // reduced motion and during the loading screen, so then it doesn't move.)
    const sw = config.camera.swing
    const look = Math.max(this._rest.z - this._focusZ(morph), 1) // distance to the model's depth
    // (a section can turn less: its `swing` share, blended between sections like the camera)
    const share = THREE.MathUtils.lerp(this.sections[i0].swing ?? 1, this.sections[i0 + 1].swing ?? 1, f)
    const reach = Math.tan(THREE.MathUtils.degToRad(sw.angle * share)) * look
    this._swingTarget.set(this.pointer.x * reach, this.pointer.y * reach * sw.vertical, 0)
    this._swing.lerp(this._swingTarget, this._snap ? 1 : 1 - Math.exp(-delta * sw.speed))
    if (this.cameraEnabled) {
      this.camera.position.copy(this._rest).add(this._swing)
      this._lookAt.set(this._rest.x, this._rest.y, this._rest.z - look)
      this.camera.lookAt(this._lookAt)
      // the lens raycasts with this camera later in the same frame
      this.camera.updateMatrixWorld()
    }
    this._snap = false

    // ── 4. Background particles turn as you scroll ──
    this.ambient?.setScroll(this.scroll.scroll)
  }

  /** Depth (world z) of the model being looked at, blended between sections. */
  _focusZ(morph) {
    const last = this.layouts.length - 1
    const a = THREE.MathUtils.clamp(Math.floor(morph), 0, last)
    const b = Math.min(a + 1, last)
    return THREE.MathUtils.lerp(this.layouts[a].z, this.layouts[b].z, smooth(THREE.MathUtils.clamp(morph - a, 0, 1)))
  }

  dispose() {
    for (const t of [...this.morphTriggers, this.disperseTrigger, ...this.spinTriggers]) t?.kill()
    ScrollTrigger.removeEventListener('refresh', this._onRefresh)
    this.particles.onShapeChange = null
  }
}
