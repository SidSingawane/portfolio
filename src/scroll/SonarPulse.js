import gsap from 'gsap'
import { config, prefersReducedMotion } from '../config.js'
import { SECTION_ORDER } from './Choreography.js'

/**
 * Timing of the Soundings pulses, merged with an optional `config.sonarPulse`
 * block. (The same block can also tune the pulse's look: see
 * PULSE_DEFAULTS in src/particles/ParticleSystem.js.)
 */
export const DEFAULTS = {
  pulses: 3, // one per testimonial card
  gap: 0.45, // seconds between them
  formed: 0.1, // the rings count as formed once the scroll morph is within this of their shape (0 = exactly)
  settle: 0.15, // …and have stayed formed this long (s), so scrolling straight past doesn't fire it
  cooldown: 3, // seconds before the train can play again, however the view changes
}

/** A section's particle shape index (sections without a shape don't count). */
export const shapeIndexOf = (id) => SECTION_ORDER.filter((s) => config.sections[s].shape).indexOf(id)

/**
 * Testimonials that arrive like sonar: when the testimonial cards have been
 * revealed (src/site/reveal.js adds .is-visible to the [data-stagger] grid)
 * AND the sonar rings behind them have formed, three pulses of light travel
 * out through the rings, one per card (ParticleSystem.pulse does the drawing).
 *
 * It never touches the cards or their reveal: the text appears exactly when
 * it always did, and the pulses follow as soon as the rings are there.
 * Plays once per visit to the section — it re-arms only when the grid has
 * left the screen completely, so scrolling about inside the section never
 * replays it. Reduced motion: one soft brightness swell instead (no
 * movement). No sound, no replay button.
 *
 * Nothing runs per frame except while it is armed with the grid on screen,
 * waiting for the rings to form.
 */
export class SonarPulse {
  /**
   * @param {object} o
   * @param {import('../particles/ParticleSystem.js').ParticleSystem} o.particles
   * @param {number} [o.shapeIndex]  the sonar rings' shape (default: the 'soundings' section's)
   * @param {Element} [o.grid]       the revealed block (default: #soundings .testimonial-grid)
   */
  constructor({ particles, shapeIndex = shapeIndexOf('soundings'), grid = document.querySelector('#soundings .testimonial-grid') } = {}) {
    this.particles = particles
    this.shapeIndex = shapeIndex
    this.grid = grid
    this.options = { ...DEFAULTS, ...config.sonarPulse }
    this.armed = true
    this._waiting = false
    this._formedSince = -1 // ms, while the rings are formed
    this._lastTrain = -Infinity // ms

    if (!particles || !grid || shapeIndex < 0 || !('IntersectionObserver' in window)) return
    this._tick = () => this._check()
    this._observer = new IntersectionObserver((entries) => {
      // A fast scroll or a jump can queue several changes into one call
      // (in → out): only the newest says where the grid is now.
      const entry = entries[entries.length - 1]
      if (entry.isIntersecting) {
        if (this.armed) this._wait(true)
      } else {
        // gone from the screen: the next visit gets its own pulses
        this.armed = true
        this._wait(false)
      }
    })
    this._observer.observe(grid)
  }

  /** Watch (each frame) for the cards + rings to be ready, or stop watching. */
  _wait(on) {
    if (on === this._waiting) return
    this._waiting = on
    this._formedSince = -1
    if (on) gsap.ticker.add(this._tick)
    else gsap.ticker.remove(this._tick)
  }

  _check() {
    const p = this.particles
    const o = this.options
    const now = performance.now()
    // the cards first (their own reveal decides when), then the rings
    if (!this.grid.classList.contains('is-visible') || p.mode !== 'scroll') return
    const formed = Math.abs(p.state.morph - this.shapeIndex) <= o.formed && p.state.scatter < 0.05
    if (!formed) {
      this._formedSince = -1
      return
    }
    if (this._formedSince < 0) this._formedSince = now
    if (now - this._formedSince < o.settle * 1000 || now - this._lastTrain < o.cooldown * 1000) return

    // One pulse per card, a beat apart; under reduced motion a single still swell
    const count = prefersReducedMotion ? 1 : o.pulses
    for (let i = 0; i < count; i++) p.pulse(this.shapeIndex, { delay: i * o.gap })
    this._lastTrain = now
    this.armed = false
    this._wait(false)
  }

  dispose() {
    this._observer?.disconnect()
    this._wait(false)
  }
}
