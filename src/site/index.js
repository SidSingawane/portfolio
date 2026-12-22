import { initLoader, whenLoaderDone } from './loader.js'
import { initHeader } from './header.js'
import { initNavRim } from './navRim.js'
import { initDrawer } from './drawer.js'
import { initScrollSpy } from './scrollSpy.js'
import { initRoutes } from './routes.js'
import { initAnchors } from './anchors.js'
import { initSound } from './sound.js'
import { initCopyButtons } from './copy.js'
import { initMagnetic } from './magnetic.js'
import { initCardGlow } from './cardGlow.js'
import { initProjectCards } from './projectCards.js'
import { initFloatCards } from './floatCards.js'
import { initMetalCta } from './metalCta.js'
import { initBentoVideo } from './bentoVideo.js'
import { initDepthGauge } from './depthGauge.js'
import { initPauseOffscreen } from './pauseOffscreen.js'
import { initPageTransition } from './pageTransition.js'
import { initHeroCursor } from './heroCursor.js'
import { initReveals } from './reveal.js'
import { initSplitText } from './splitText.js'
import { initTocTuck } from './tocTuck.js'

/**
 * The portfolio's own behaviours (everything the original site script did
 * that the particle engine does not replace), as one entry point.
 *
 *   import { initLoader, initSite } from './site/index.js'
 *   const loader = initLoader()            // first thing, before any await
 *   const scroll = new SmoothScroll()
 *   const site = initSite({ page: 'home', scroll, ready: introDone })
 *   …after the intro, once scroll.start() has run:
 *   site.goToInitialRoute()
 *
 * Not ported (the engine replaces them): the #code-rain marine snow, the
 * hero water and side-ray WebGL, the hero parallax and text reflection, the
 * wheel-inertia smooth scroll, the old dot+ring cursor, theme code.
 */

export { initLoader, whenLoaderDone }
export {
  initHeader,
  initNavRim,
  initDrawer,
  initScrollSpy,
  initRoutes,
  initAnchors,
  initSound,
  initCopyButtons,
  initMagnetic,
  initCardGlow,
  initProjectCards,
  initFloatCards,
  initBentoVideo,
  initDepthGauge,
  initPauseOffscreen,
  initPageTransition,
  initHeroCursor,
  initReveals,
  initSplitText,
  initTocTuck,
}
export { ROUTES } from './routes.js'
export { NAV_OFFSET } from './scrolling.js'

// If `ready` never settles (a stalled intro, a broken loader), content must
// not stay hidden forever: reveals start this long after the loader is done
// at the latest (the old script's 4s safety timer).
const SAFETY_MS = 4000
// …and in any case this long after initSite(): the loader's own hard cap
// (2.6s + its 0.4s backstop) plus the safety time. Only matters if
// initLoader() is never called while html.is-loading is set.
const HARD_CAP_MS = 3000 + SAFETY_MS

/**
 * Start every site behaviour for this page. Call it once, early (right
 * after creating SmoothScroll, before awaiting anything): the page
 * transition's enter and the header state should run on the first frames.
 *
 * Each feature looks up its own DOM hooks and quietly does nothing when they
 * are missing, so the same call works on the home page and the case studies.
 *
 * @param {object} options
 * @param {'home'|'case'} options.page
 *   home: also scroll spy, clean-URL routes, depth gauge, bento videos,
 *   the memory strip's off-screen pause (both pages: floating cards)
 * @param {object} [options.scroll] the engine's SmoothScroll instance:
 *   scrollTo(target, { offset, immediate, duration }), stop(), start(),
 *   .lenis (null under reduced motion), .scroll
 * @param {Promise<any>} [options.ready] resolves when content may start
 *   revealing (home: after the particle intro; case: loader done).
 *   Default: when the loader is done. A rejection counts as ready.
 * @param {boolean} [options.reveals=true] run the [data-reveal] /
 *   [data-stagger] IntersectionObserver reveal system (adds html.js)
 * @param {boolean} [options.splitText] run the word-split heading reveal.
 *   Default: on case studies only (on home the engine's SplitText does the
 *   headings). Never touches an element carrying the engine's [data-split].
 * @returns {{ destroy(): void, goToInitialRoute(): boolean }}
 */
export function initSite({ page, scroll, ready, reveals = true, splitText = page === 'case' } = {}) {
  const home = page === 'home'
  const cleanups = []

  // Each feature is isolated: one that throws (odd markup, an old browser)
  // must not take the rest of the page's behaviour down with it.
  const run = (name, start) => {
    try {
      const off = start()
      if (typeof off === 'function') cleanups.push(off)
      return off
    } catch (err) {
      console.error(`[site] ${name} failed to start`, err)
      return null
    }
  }

  // Only the reveals wait for it (and only they need its safety timers).
  const gate = reveals || splitText ? createGate(ready) : null

  run('sound', initSound)
  // before the bento videos: they ask it whether to play
  run('header', initHeader)
  run('nav rim', initNavRim) // after the header: it reads .is-scrolled
  run('drawer', () => initDrawer({ scroll }))

  let routes = null
  run('routes', () => {
    routes = initRoutes({ scroll, onHome: home })
    return routes.destroy
  })
  run('anchors', () => initAnchors({ scroll }))
  if (home) run('scroll spy', initScrollSpy)
  // case studies: the contents rail fades out before it slides under the nav
  if (!home) run('toc tuck', initTocTuck)

  run('copy buttons', initCopyButtons)
  run('magnetic', initMagnetic)
  run('project cards', initProjectCards)
  run('floating cards', () => initFloatCards({ scroll }))
  run('card glow', initCardGlow)
  // (the depth gauge — "0 m … −42 m" with the section name down the right
  //  edge — was removed at the user's request; depthGauge.js is kept, unused)
  if (home) run('bento video', initBentoVideo)
  // Only the home page has the memory strip; elsewhere it finds nothing.
  if (home) run('pause offscreen', initPauseOffscreen)

  // Split first, so the word spans exist before any .is-visible lands.
  if (splitText) run('split text', () => initSplitText({ gate, withReveals: reveals }))
  if (reveals) run('reveals', () => initReveals({ gate }))

  run('metal cta', initMetalCta)

  // (the ring burst is the loading screen's alone: case studies open with the
  //  plain lift, at the user's request on 2026-11-18)
  run('page transition', initPageTransition)

  return {
    destroy() {
      while (cleanups.length) {
        const off = cleanups.pop()
        try {
          off()
        } catch (err) {
          console.error('[site] cleanup failed', err)
        }
      }
    },
    /**
     * Home: if the URL is a clean route (/work, /highlights, /about,
     * /contact) jump to that section without animation. Otherwise nothing.
     * Call it once the intro is over. Returns whether it jumped.
     */
    goToInitialRoute() {
      return routes ? routes.goToInitialRoute() : false
    },
  }
}

/** One promise for "content may reveal now": `ready`, or the safety timers. */
function createGate(ready) {
  return new Promise((resolve) => {
    const open = () => resolve()
    Promise.resolve(ready === undefined ? whenLoaderDone() : ready).then(open, open)
    whenLoaderDone().then(() => window.setTimeout(open, SAFETY_MS))
    if (document.documentElement.classList.contains('is-loading')) window.setTimeout(open, HARD_CAP_MS)
  })
}
