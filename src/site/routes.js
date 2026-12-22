import { listen, isModifiedClick, closestFrom } from './env.js'
import { NAV_OFFSET, elementY, scrollToY, focusTarget } from './scrolling.js'

/**
 * Clean section URLs: /work, /highlights, /about and /contact scroll to the
 * matching home-page section, with no # in the URL. Vercel (and the Vite dev
 * middleware) serve index.html for these paths on a direct visit.
 *
 * Path → section id. Looked up at click time, so a section that is missing
 * (renamed, or not built yet) simply falls through to a normal navigation
 * instead of breaking anything.
 */
export const ROUTES = {
  '/work': 'work',
  '/highlights': 'highlights',
  '/about': 'about',
  '/contact': 'contact',
}

const cleanPath = (p) => (p || '/').replace(/\/+$/, '') || '/'
const isRoute = (path) => Object.prototype.hasOwnProperty.call(ROUTES, path)

/**
 * - Home, clean-path link: the click is taken over, the page smooth-scrolls
 *   through the engine's SmoothScroll to the section top minus 90px (the
 *   floating nav), and history.pushState records the path. '/' scrolls to
 *   the top. Back/forward (popstate) re-syncs the scroll.
 * - Off home (case studies) nothing is taken over: the page transition
 *   (pageTransition.js) does a full navigation to /work etc., and the home
 *   page then jumps there through goToInitialRoute().
 * - Ignored: modified / non-left clicks, clicks something else already
 *   handled (defaultPrevented), and any href containing '#' (anchors.js).
 * - Deep links do NOT scroll on load by themselves: the home page has to
 *   finish its intro first, so the integrator calls goToInitialRoute().
 *
 * @param {{ scroll?: object, onHome: boolean }} options
 * @returns {{ destroy(): void, goToInitialRoute(): boolean }}
 */
export function initRoutes({ scroll, onHome }) {
  const sectionFor = (path) => {
    const id = ROUTES[path]
    return id ? document.getElementById(id) : null
  }

  /** Scroll to '/' or a route's section. False when there is nothing to scroll to. */
  const go = (path, { immediate = false } = {}) => {
    if (path === '/') {
      scrollToY(scroll, 0, { immediate })
      return true
    }
    const el = sectionFor(path)
    if (!el) return false
    scrollToY(scroll, elementY(el, NAV_OFFSET), { immediate })
    return true
  }

  const onClick = (event) => {
    if (!onHome || event.defaultPrevented || isModifiedClick(event)) return
    const a = closestFrom(event.target, 'a')
    if (!a) return
    // A link meant for another tab/window, or a download, is not ours to take over.
    if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return
    const href = a.getAttribute('href')
    if (href == null || href.indexOf('#') !== -1) return
    const path = cleanPath(href)

    if (path === '/') {
      event.preventDefault()
      go('/')
      // (a second click on the same link doesn't stack a duplicate entry)
      if (cleanPath(window.location.pathname) !== '/') history.pushState({}, '', '/')
      // keyboard users continue from where they jumped to (the drawer may have
      // just closed and taken the focused link out of the tab order)
      focusTarget(document.getElementById('top'))
      return
    }
    // Not a route, or its section is missing: let it navigate normally.
    if (!isRoute(path) || !sectionFor(path)) return
    event.preventDefault()
    go(path)
    if (cleanPath(window.location.pathname) !== path) history.pushState({}, '', path)
    focusTarget(sectionFor(path))
  }

  const onPopState = () => {
    if (!onHome) return
    const path = cleanPath(window.location.pathname)
    if (isRoute(path)) go(path)
    else if (path === '/') go('/')
  }

  const offs = [listen(document, 'click', onClick), listen(window, 'popstate', onPopState)]

  return {
    destroy() {
      offs.forEach((off) => off())
    },
    /**
     * On home, when the URL is a clean route (/work …), jump straight to its
     * section (no animation). Anything else: do nothing. Returns whether it
     * jumped. Works even if Lenis is still stopped.
     */
    goToInitialRoute() {
      if (!onHome) return false
      const path = cleanPath(window.location.pathname)
      if (!isRoute(path)) return false
      const jumped = go(path, { immediate: true })
      if (jumped) focusTarget(sectionFor(path))
      return jumped
    },
  }
}
