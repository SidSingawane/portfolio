import gsap from 'gsap'
import { config } from '../config.js'
import { listen, reducedMotion } from './env.js'

/**
 * Floating cards: every card tilts, rolls and shrinks as a pure function of
 * where it sits in the viewport, like cards drifting on water.
 *
 *   card top at the bottom edge ── centre of the screen ── bottom at the top edge
 *   p = 0                          p = 0.5                 p = 1
 *   rotate  −5.25°        →        0°             →        +3.44°
 *   rotateX −20° (bottom away) →   0°             →        +20° (top away)
 *   scale   0.8   → 1 (p 0.4) …… 1 (p 0.6) →               0.8
 *
 * The float itself — cards drifting on for a moment after the wheel stops —
 * comes from Lenis' smooth scroll (config.scroll.lerp), which these
 * transforms follow frame by frame. Each card has its own vanishing point
 * (perspective in its own transform), so neighbours in a grid roll on their
 * own. Numbers: config.floatCards.
 *
 * Every card gets an inline `transform`, which outranks the reveal's slide
 * (the fade-in stays); .is-floating takes `transform` out of the card's CSS
 * transitions so the per-frame writes aren't smeared. Memory photos keep
 * their tilt (added on top) and their hover straighten + grow, eased here.
 *
 * Off on phones (narrower than config.floatCards.minWidth) and with reduced
 * motion: cards then sit flat, exactly as styled. Switches live when the
 * window crosses the breakpoint.
 * @returns {() => void} destroy
 */

const DEFAULTS = {
  // Everything that floats: home cards, case-study cards and image frames.
  selector: [
    '.project-card',
    '.bento-item',
    '.about-copy',
    '.stat-card',
    '.memory-card',
    '.testimonial-card',
    '.closing-panel',
    '.cs-card',
    '.cs-metric-card',
    '.cs-quote-card',
    '.cs-hero__image',
    '.cs-visual',
    '.cs-challenge__visual',
    '.cs-solution-block__visual',
  ].join(','),
  minWidth: 768, // px: narrower screens keep the cards flat (as the reference does)
  rotate: [-5.25, 3.44], // deg at p 0 and p 1 (0 at the centre)
  rotateX: [-20, 20], // deg at p 0 and p 1 (0 at the centre)
  scale: 0.8, // at p 0 and p 1…
  hold: [0.4, 0.6], // …full size between these progresses
  perspective: 1200, // px
}

// Memory photos: their resting tilt (the tilt-* classes) and hover look.
const MEMORY_TILT = { 'tilt-left': -7, 'tilt-right': 5, 'tilt-left-soft': -3.5, 'tilt-right-soft': 7 }
const MEMORY_HOVER_SCALE = 1.04
const MEMORY_HOVER_TAU = 0.09 // s — about the old 300ms spring

const lerp = (a, b, t) => a + (b - a) * t
const docTop = (el) => {
  let top = 0
  for (let node = el; node; node = node.offsetParent) top += node.offsetTop
  return top
}

export function initFloatCards({ scroll } = {}) {
  if (reducedMotion()) return () => {}
  const opts = { ...DEFAULTS, ...config.floatCards }
  const root = document.documentElement
  const media = window.matchMedia(`(min-width: ${opts.minWidth}px)`)

  let cards = [] // { el, top, height, pStart, pEnd, tilt, hover, hoverTarget, last }
  let enabled = false
  let dirty = true // offsets need measuring
  let lastY = NaN
  let lastVh = 0
  let resizeObserver = null

  const collect = () => {
    cards = [...document.querySelectorAll(opts.selector)].map((el) => {
      let tilt = 0
      for (const [cls, deg] of Object.entries(MEMORY_TILT)) if (el.classList.contains(cls)) tilt = deg
      return { el, top: 0, height: 0, tilt, memory: el.classList.contains('memory-card'), hover: 0, hoverTarget: 0, last: '' }
    })
  }

  const measure = () => {
    const vh = window.innerHeight
    const maxY = Math.max(0, root.scrollHeight - vh)
    for (const c of cards) {
      c.top = docTop(c.el)
      c.height = c.el.offsetHeight
      // progress at the very top and the very bottom of the page (see reach())
      c.pStart = (vh - c.top) / (vh + c.height)
      c.pEnd = (vh - (c.top - maxY)) / (vh + c.height)
    }
    dirty = false
  }

  /**
   * The page's ends can stop a card short of the centre, leaving it tilted
   * for good where people rest: a card already on screen when the page opens
   * (a case study's cover) starts flat and only rolls away as it leaves; the
   * last card (the contact panel on tall screens) lands flat at the bottom.
   */
  const reach = (c, p) => {
    if (c.pStart > 0) {
      if (c.pStart >= 0.5) return 0.5 + ((p - c.pStart) * 0.5) / (1 - c.pStart)
      return p < 0.5 ? 0.5 : p
    }
    if (c.pEnd > 0 && c.pEnd < 0.5) return Math.min(0.5, (p * 0.5) / c.pEnd)
    return p
  }

  /** p (0 = top at the bottom edge … 1 = bottom at the top edge) → transform. */
  const transformFor = (c, p) => {
    const [r0, r1] = opts.rotate
    const [x0, x1] = opts.rotateX
    const [h0, h1] = opts.hold
    const rz = p < 0.5 ? lerp(r0, 0, p / 0.5) : lerp(0, r1, (p - 0.5) / 0.5)
    const rx = p < 0.5 ? lerp(x0, 0, p / 0.5) : lerp(0, x1, (p - 0.5) / 0.5)
    let s = p < h0 ? lerp(opts.scale, 1, p / h0) : p > h1 ? lerp(1, opts.scale, (p - h1) / (1 - h1)) : 1
    let tilt = 0
    if (c.memory) {
      // resting tilt, straightened and grown while hovered
      tilt = c.tilt * (1 - c.hover)
      s *= 1 + (MEMORY_HOVER_SCALE - 1) * c.hover
    }
    return `scale(${s.toFixed(4)}) perspective(${opts.perspective}px) rotate(${(rz + tilt).toFixed(3)}deg) rotateX(${rx.toFixed(3)}deg)`
  }

  // GSAP ticker: (time s, deltaTime ms). Runs after Lenis (a priority
  // callback), so it reads this frame's smoothed scroll position.
  const tick = (time, deltaTime) => {
    if (dirty) measure()
    const y = scroll ? scroll.scroll : window.scrollY
    const vh = window.innerHeight
    let animating = false
    for (const c of cards) {
      if (!c.memory || c.hover === c.hoverTarget) continue
      const k = 1 - Math.exp(-deltaTime / 1000 / MEMORY_HOVER_TAU)
      c.hover += (c.hoverTarget - c.hover) * k
      if (Math.abs(c.hoverTarget - c.hover) < 0.002) c.hover = c.hoverTarget
      animating = true
    }
    if (y === lastY && vh === lastVh && !animating) return
    lastY = y
    lastVh = vh
    const margin = vh * 0.25
    for (const c of cards) {
      const top = c.top - y // top in the viewport
      if (top > vh + margin || top + c.height < -margin) continue // well off screen: leave it
      const p = reach(c, Math.min(1, Math.max(0, (vh - top) / (vh + c.height))))
      const t = transformFor(c, p)
      if (t !== c.last) {
        c.el.style.transform = t
        c.last = t
      }
    }
  }

  const enable = () => {
    if (enabled) return
    enabled = true
    collect()
    for (const c of cards) c.el.classList.add('is-floating')
    root.classList.add('cards-float')
    dirty = true
    lastY = NaN
    // the page height settles as fonts and images arrive: re-measure then
    resizeObserver = new ResizeObserver(() => {
      dirty = true
      lastY = NaN
    })
    resizeObserver.observe(document.body)
    gsap.ticker.add(tick)
  }

  const disable = () => {
    if (!enabled) return
    enabled = false
    gsap.ticker.remove(tick)
    resizeObserver?.disconnect()
    resizeObserver = null
    root.classList.remove('cards-float')
    for (const c of cards) {
      c.el.classList.remove('is-floating')
      c.el.style.removeProperty('transform')
    }
    cards = []
  }

  const sync = () => (media.matches ? enable() : disable())

  // Memory photos: hover straightens + grows them (the CSS :hover transform
  // is outranked by the inline one, so it's eased here instead).
  const hoverOf = (target) => target?.closest?.('.memory-card')
  const setHover = (el, on) => {
    const c = el && cards.find((x) => x.el === el)
    if (c) c.hoverTarget = on ? 1 : 0
  }

  const offs = [
    listen(media, 'change', sync),
    listen(window, 'resize', () => {
      dirty = true
      lastY = NaN
    }),
    listen(document, 'pointerover', (e) => setHover(hoverOf(e.target), true)),
    listen(document, 'pointerout', (e) => {
      const from = hoverOf(e.target)
      if (from && hoverOf(e.relatedTarget) !== from) setHover(from, false)
    }),
  ]
  sync()

  return () => {
    offs.forEach((off) => off())
    disable()
  }
}
