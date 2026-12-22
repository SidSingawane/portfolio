import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'
import { config } from '../config.js'

gsap.registerPlugin(ScrollTrigger)

/**
 * Lenis smooth scrolling, kept in lock-step with ScrollTrigger.
 * With reduced motion (or config.scroll.smooth = false) it falls back to
 * native scrolling but keeps the same API.
 */
export class SmoothScroll {
  constructor() {
    this.lenis = null
    this._raf = null

    if (config.scroll.smooth) {
      this.lenis = new Lenis({
        lerp: config.scroll.lerp,
        wheelMultiplier: config.scroll.wheelMultiplier,
        smoothWheel: true,
        autoRaf: false, // GSAP's ticker drives it (one shared frame loop)
      })
      // Every Lenis scroll step → ScrollTrigger recalculates immediately.
      this.lenis.on('scroll', ScrollTrigger.update)
      this._raf = (time) => this.lenis.raf(time * 1000)
      // prioritize = true: runs before the 3D render in the same frame.
      gsap.ticker.add(this._raf, false, true)
      // No GSAP lag-smoothing: it would fight Lenis' own timing.
      gsap.ticker.lagSmoothing(0)
    }
  }

  get scroll() {
    return this.lenis ? this.lenis.scroll : window.scrollY
  }

  /** Smooth-scroll to a selector, element or pixel value. */
  scrollTo(target, { immediate = false, offset = 0, duration = 1.6 } = {}) {
    if (this.lenis) {
      this.lenis.scrollTo(target, {
        offset,
        immediate,
        duration,
        easing: (t) => 1 - Math.pow(1 - t, 4),
      })
      return
    }
    const el = typeof target === 'string' ? document.querySelector(target) : target
    const top =
      typeof el === 'number' ? el : el ? el.getBoundingClientRect().top + window.scrollY + offset : 0
    window.scrollTo({ top, behavior: immediate || !config.scroll.smooth ? 'auto' : 'smooth' })
  }

  /** Freeze scrolling (loading screen, open menu). */
  stop() {
    if (this.lenis) this.lenis.stop()
    document.documentElement.classList.add('scroll-locked')
  }

  start() {
    if (this.lenis) this.lenis.start()
    document.documentElement.classList.remove('scroll-locked')
  }

  destroy() {
    if (this._raf) gsap.ticker.remove(this._raf)
    this.lenis?.destroy()
  }
}
