import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

import { initSite, initLoader } from '../site/index.js'
import { SmoothScroll } from '../scroll/SmoothScroll.js'
import { Cursor } from '../cursor/Cursor.js'
import { CaseScene } from './CaseScene.js'
import { CursorHints } from './cursorHints.js'
import { caseConfig } from './settings.js'

gsap.registerPlugin(ScrollTrigger)

/**
 * Entry of the four case-study pages (case-study-*.html): the original
 * loading screen + site behaviours, Lenis smooth scrolling, the engine
 * cursor, and the light particle scene behind the content (src/case/).
 *
 * Boot order:
 *   1. the loading screen decides whether it shows (once per session)
 *   2. Lenis starts frozen while it's up
 *   3. cursor (DOM — works without WebGL) + its sizes over small links
 *   4. the particle scene (skipped cleanly without WebGL)
 *   5. site behaviours (nav, drawer, reveals, sound…), gated on the loader
 *   6. when the loader leaves: scrolling unlocks, the dust fades in
 */
export class CasePage {
  init() {
    window.__sidBooted = true // the head script's watchdog stands down
    // ── 1. Loading screen (the SOURCE logo + 0–100% counter + wipe) ──
    this.loader = initLoader()
    // Never leave the page locked if the loader can't report back (its CSS
    // failsafe hides it at 6 s): unlock at caseConfig.loaderFailsafe anyway.
    const failsafe = new Promise((resolve) => (this._failsafe = setTimeout(resolve, caseConfig.loaderFailsafe * 1000)))
    this.ready = Promise.race([Promise.resolve(this.loader.done), failsafe])

    // ── 2. Smooth scroll, frozen while the loading screen is up ──
    this.scroll = new SmoothScroll()
    if (!this.loader.skipped) this.scroll.stop()

    // ── 3. Engine cursor: inverting dot (DOM) + sizes for small links ──
    this.cursor = new Cursor(cursorElement())
    this.hints = new CursorHints()

    // ── 4. Light particle scene behind the content ──
    try {
      this.scene = new CaseScene({
        canvas: canvasElement(),
        cursor: this.cursor,
        scroll: this.scroll,
      })
    } catch (err) {
      // No WebGL (old device, disabled GPU…): the page is complete without it.
      console.error('[webgl] scene failed to start — showing the page without particles', err)
      this.scene = null
      document.documentElement.classList.add('no-webgl')
    }

    // ── 5. Site behaviours (nav, drawer, ToC anchors via Lenis, reveals,
    //    card glow, sound…), gated on the loading screen ──
    this.site = initSite({ page: 'case', scroll: this.scroll, ready: this.ready })

    // ── 6. Loading screen gone → unlock + fade the particles in ──
    this.ready.then(() => {
      if (this._destroyed) return
      clearTimeout(this._failsafe)
      this.scroll.start()
      this.scene?.show()
      // (a no-op on case studies today — clean routes are home-only — kept
      //  so a future #hash deep link lands through the same path)
      this.site?.goToInitialRoute?.()
      // Late fonts / the cover image may have changed the page height
      ScrollTrigger.refresh()
    })
    return this
  }

  destroy() {
    this._destroyed = true
    clearTimeout(this._failsafe)
    this.site?.destroy?.()
    this.hints?.destroy()
    this.cursor?.destroy()
    this.scene?.destroy()
    this.scroll?.destroy()
    document.documentElement.classList.remove('no-webgl', 'scroll-locked')
  }
}

/** The WebGL canvas from the page markup (created if a page lacks it —
 *  first in <body>, so the page content still paints on top of it). */
function canvasElement() {
  let canvas = document.querySelector('canvas.webgl')
  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.className = 'webgl'
    canvas.setAttribute('aria-hidden', 'true')
    document.body.prepend(canvas)
  }
  return canvas
}

/** The cursor dot from the page markup (created if a page lacks it). */
function cursorElement() {
  let el = document.querySelector('.cursor')
  if (!el) {
    el = document.createElement('div')
    el.className = 'cursor'
    el.setAttribute('aria-hidden', 'true')
    document.body.appendChild(el)
  }
  return el
}
