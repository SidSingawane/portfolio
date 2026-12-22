import gsap from 'gsap'
import { config, prefersReducedMotion } from '../config.js'

// Elements the dot reacts to. data-cursor="400" sets the hover size for
// that element (px); data-cursor="hover", plain links and buttons use
// config.cursor.hoverSize. data-cursor-label="Open case" also writes those
// words inside the circle, over that element and everything inside it.
const HOVER_TARGETS = '[data-cursor], [data-cursor-label], a, button'
const LABELLED = '[data-cursor-label]'
// Circle left on each side of a label, so the words never touch its edge
// (the circle is never smaller than the label's width plus twice this).
const LABEL_AIR = 18

/**
 * Custom cursor (like the reference): one white dot glued to the mouse.
 * It uses mix-blend-mode: difference (see cursor.css), so it INVERTS what's
 * under it — white over the dark page, dark over white text. Over links it
 * grows smoothly into a big inverting circle, and over elements carrying
 * data-cursor-label (the project cards) the circle also says what a click
 * does ("Open case").
 *
 * Its partner, the faint disc trailing behind it, lives in the 3D scene
 * (src/cursor/CursorDisc.js) and reads `hovering` from here.
 * Disabled on touch devices.
 */
export class Cursor {
  constructor(el) {
    this.el = el
    this.enabled = config.cursor.enabled
    this.hovering = false
    this._hoverEl = null // the link / button under the pointer right now (or null)
    if (!this.enabled) {
      el.remove()
      return
    }
    // The words shown inside the circle (data-cursor-label). A child, so the
    // dot's own mix-blend-mode inverts them along with it: they read as the
    // page itself, cut out of the inverted circle. Hidden from assistive
    // tech with the rest of the dot (.cursor is aria-hidden).
    this.label = document.createElement('span')
    this.label.className = 'cursor-label'
    el.appendChild(this.label)
    this._labelText = ''
    // Reduced motion (incl. the ?reduced-motion preview): the label swaps
    // without a fade, like the size already does (see _tick).
    if (prefersReducedMotion) el.classList.add('is-still')
    const c = config.cursor
    this.size = c.dotSize // current diameter (px), eased toward targetSize
    this.targetSize = c.dotSize
    // The box itself never changes size frame to frame: it is laid out once
    // at the largest size the circle can take (config hoverSize or any
    // data-cursor value), and the eased size is drawn with a transform
    // scale, so the ticker only ever writes `transform` (compositor-only).
    // Drawn big and scaled down, the circle stays crisp at every size.
    this.box = 0
    this._fitBox(Math.max(c.dotSize, c.hoverSize, ...[...document.querySelectorAll('[data-cursor]')].map((n) => Number(n.dataset.cursor) || 0)))
    this.x = -100
    this.y = -100
    document.documentElement.classList.add('has-custom-cursor')
    this._apply()

    this._onMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      // Glued to the mouse: no easing on the position
      this.x = e.clientX
      this.y = e.clientY
      this._apply()
      if (!this.visible) this._show(true)
      // Re-check what's under the pointer on every move, so the dot can never
      // stay big after its link disappears (e.g. the menu closing on click).
      this._check(e.target)
    }
    // Entering an element → check it; leaving → check where we went (null = outside)
    this._onOver = (e) => this._check(e.target)
    this._onOut = (e) => this._check(e.relatedTarget)
    this._onLeave = () => this._show(false)

    // The size eases on GSAP's ticker (the same frame loop as everything else)
    this._tick = (time, deltaMs) => {
      if (Math.abs(this.targetSize - this.size) < 0.05) return
      const k = prefersReducedMotion ? 1 : 1 - Math.exp((-c.sizeSpeed * deltaMs) / 1000)
      this.size += (this.targetSize - this.size) * k
      this._apply()
    }
    gsap.ticker.add(this._tick)

    window.addEventListener('pointermove', this._onMove, { passive: true })
    document.addEventListener('pointerover', this._onOver)
    document.addEventListener('pointerout', this._onOut)
    document.documentElement.addEventListener('pointerleave', this._onLeave)
  }

  /**
   * Lay the box out at `px` (never smaller than it already is). Only runs
   * at start-up and on the rare hover whose size is bigger than any seen.
   */
  _fitBox(px) {
    if (px <= this.box) return
    this.box = px
    this.el.style.width = this.el.style.height = `${px}px`
  }

  /**
   * Write position + size (centred on the mouse) in one transform: the box
   * is scaled down to the current size, and the label is scaled back up by
   * the inverse so its words stay their real, unscaled size.
   */
  _apply() {
    const b = this.box
    const k = this.size / b
    this.el.style.transform = `translate3d(${this.x - b / 2}px, ${this.y - b / 2}px, 0) scale(${k})`
    if (this._labelText) this.label.style.transform = `scale(${1 / k})`
  }

  _show(on) {
    this.visible = on
    gsap.to(this.el, { opacity: on ? 1 : 0, duration: 0.3, overwrite: true })
  }

  /** Is a link / button (or one of its children) under the pointer? */
  _check(el) {
    const target = el?.closest?.(HOVER_TARGETS) ?? null
    if (target !== this._hoverEl) this._hover(target)
  }

  /**
   * Grow to the element's size (data-cursor="400" → 400px), or back to the
   * dot. Inside a [data-cursor-label] element the circle shows its words
   * and takes its size when the hovered element has none of its own (the
   * "View case study" link inside a card keeps the card's circle).
   */
  _hover(target) {
    this._hoverEl = target
    const c = config.cursor
    this.hovering = !!target
    const labelled = target ? target.closest(LABELLED) : null
    const text = labelled ? labelled.dataset.cursorLabel.trim() : ''
    const own = Number(target?.dataset.cursor) || Number(labelled?.dataset.cursor)
    let size = !target ? c.dotSize : own > 0 ? own : c.hoverSize
    if (text) {
      if (text !== this._labelText) {
        this._labelText = text
        this.label.textContent = text
      }
      // One layout read, on hover changes only: never smaller than the words.
      size = Math.max(size, this.label.offsetWidth + LABEL_AIR * 2)
    }
    // The old words stay in the span while they fade out with the shrink.
    this.el.classList.toggle('has-label', !!text)
    this._fitBox(size)
    this.targetSize = size
    this._apply()
  }

  destroy() {
    if (!this.enabled) return
    gsap.ticker.remove(this._tick)
    window.removeEventListener('pointermove', this._onMove)
    document.removeEventListener('pointerover', this._onOver)
    document.removeEventListener('pointerout', this._onOut)
    document.documentElement.removeEventListener('pointerleave', this._onLeave)
    document.documentElement.classList.remove('has-custom-cursor')
    this.label.remove()
    this.el.style.width = this.el.style.height = this.el.style.transform = ''
    this.el.classList.remove('has-label', 'is-still')
  }
}
