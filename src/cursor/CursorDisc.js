import { config, prefersReducedMotion } from '../config.js'

/**
 * The faint disc that trails behind the cursor dot (like the reference).
 *
 * A plain DOM circle just under the cursor dot, ABOVE the page — so it
 * stays visible over the see-through cards (it used to live inside the 3D
 * scene, which put it behind every card). It follows the mouse a little
 * lazily and shrinks away while the cursor is over a link (the dot grows
 * instead). Size and opacity: config.cursor.disc.
 *
 * Still registered with Experience (update runs on the shared frame loop)
 * and still reads `lens` for "is the mouse in the window / is the scene
 * live", so it appears and hides exactly when it did before.
 */
export class CursorDisc {
  constructor({ lens, cursor }) {
    this.lens = lens // MouseLens / CaseLens: "is the mouse in the window", after the intro
    this.cursor = cursor // Cursor (DOM dot): position + `hovering`
    this.enabled = config.cursor.enabled && lens.enabled
    this.scale = 0 // 0 = hidden … 1 = full size (eased)
    this.x = 0
    this.y = 0
    this._placed = false
    if (!this.enabled) return

    this.el = document.createElement('div')
    this.el.className = 'cursor-disc'
    this.el.setAttribute('aria-hidden', 'true')
    this.el.style.opacity = String(config.cursor.disc.opacity)
    document.body.appendChild(this.el)
  }

  update(elapsed, delta) {
    if (!this.enabled) return
    const d = config.cursor.disc
    const lens = this.lens
    const c = this.cursor
    const shown = lens.active && lens.pointer.inside && !c.hovering && !document.documentElement.classList.contains('cursor-in-hero')

    // Follow the dot, lazily (frame-rate independent). The first time it
    // appears it starts right there (then grows in).
    if (!this._placed && shown) {
      this.x = c.x
      this.y = c.y
      this._placed = true
    }
    const follow = prefersReducedMotion ? 1 : 1 - Math.exp(-d.followSpeed * delta)
    this.x += (c.x - this.x) * follow
    this.y += (c.y - this.y) * follow

    // Grow in / shrink away (over links, or when the mouse leaves the window).
    this.scale += ((shown ? 1 : 0) - this.scale) * (1 - Math.exp(-d.scaleSpeed * delta))

    // Size: a share of the screen height, like before.
    const size = d.size * window.innerHeight
    const s = this.scale < 0.002 ? 0 : this.scale
    this.el.style.width = this.el.style.height = `${size}px`
    this.el.style.transform = `translate3d(${this.x - size / 2}px, ${this.y - size / 2}px, 0) scale(${s})`
  }

  dispose() {
    this.el?.remove()
  }
}
