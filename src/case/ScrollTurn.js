import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { config } from '../config.js'

/**
 * Turns the ambient dust cloud as the page scrolls — what the home page's
 * Choreography does with `ambient.setScroll()` every frame, with the same
 * formula: over the whole page the cloud makes config.ambient.scrollTurns
 * full turns (around x and y together).
 *
 * Why not just call ambient.setScroll(): Ambient measures the page height
 * only on resize and on a ScrollTrigger refresh. The case studies are long
 * documents whose height keeps changing as the cover image and web fonts
 * arrive — and they may not create any ScrollTrigger to trigger a refresh —
 * so here the height is re-measured whenever the page itself changes size
 * (ResizeObserver on <body>, which also fires once on start).
 */
export class ScrollTurn {
  constructor({ ambient, scroll }) {
    this.ambient = ambient
    this.scroll = scroll // SmoothScroll (Lenis, or native scroll with reduced motion)
    this._maxScroll = 1

    // Reading scrollHeight every frame would force a re-layout; measure only
    // when something changed.
    this._measure = () => {
      this._maxScroll = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1)
    }
    this._measure()
    ScrollTrigger.addEventListener('refresh', this._measure)
    if (typeof ResizeObserver !== 'undefined') {
      this._observer = new ResizeObserver(this._measure)
      this._observer.observe(document.body)
    }
  }

  resize() {
    this._measure()
  }

  update() {
    const turn = (this.scroll.scroll / this._maxScroll) * Math.PI * 2 * config.ambient.scrollTurns
    this.ambient.points.rotation.set(turn, turn, 0)
  }

  dispose() {
    ScrollTrigger.removeEventListener('refresh', this._measure)
    this._observer?.disconnect()
  }
}
