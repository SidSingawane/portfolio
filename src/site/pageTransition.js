import { listen, reducedMotion, isModifiedClick, closestFrom } from './env.js'
import { mountRingBurst } from './ringBurst.js'

const LEAVE_DELAY = 280 // ms the sheet covers the page before navigating (matches the CSS leave)
const LIFT_MARGIN = 80 // ms after the CSS arrival lift ends before its classes are cleared

/**
 * Page transition: internal links cover the page with a sheet, and the
 * next page enters by lifting it away.
 *
 * Appends .page-transition (fixed, z 9000, the page background, CSS scaleY
 * transitions). A same-origin link click to a different page adds
 * .is-leaving, notes 'sid:pt' in sessionStorage and navigates LEAVE_DELAY (280ms) later.
 * The next page's inline head script sees that note and adds html.pt-enter,
 * which paints the same black sheet from its very first frame (site.css),
 * so the new page is never visible before the sheet covers it; this module
 * then takes over that sheet and lifts it (.is-entering → .is-revealing).
 * A direct visit or reload plays no enter at all: the loading screen or the
 * home entrance already covers it (an enter here used to black out the
 * loader mid-count). Back/forward-cache returns re-lift.
 *
 * Never for: clicks something else already handled (the router's /work
 * scrolls on home, the anchors), '#'-only links, same-page links (path and
 * query unchanged), mailto:/tel:, target=_blank (or any other target),
 * download links, other origins, modified or non-left clicks.
 *
 * The click listener sits on `window`, so it runs after every document-level
 * handler (router, anchors, the engine's own) whatever order they were
 * registered in, and always sees their preventDefault().
 * `ring` (the case studies): instead of the lift, the arrival plays the
 * loading screen's opening in short — a dotted globe fades in on the black
 * sheet, then a glowing ring bursts out of its centre and the page shows
 * inside it (ringBurst.js).
 * Reduced motion: off.
 * @param {{ ring?: boolean }} [options]
 * @returns {() => void} destroy
 */
export function initPageTransition({ ring = false } = {}) {
  if (reducedMotion()) return () => {}

  const overlay = document.createElement('div')
  overlay.className = 'page-transition'
  overlay.setAttribute('aria-hidden', 'true')
  document.body.appendChild(overlay)

  const timers = new Set()
  const later = (fn, ms) => {
    const id = window.setTimeout(() => {
      timers.delete(id)
      fn()
    }, ms)
    timers.add(id)
  }

  // Clear the arrival classes once the CSS lift has finished: its duration
  // is read from the stylesheet (≈400ms) plus a small margin, so the sheet is
  // never reset mid-lift whatever site.css sets.
  const liftMs = () => {
    const cs = getComputedStyle(overlay)
    const secs = (v) => Math.max(0, ...v.split(',').map((t) => (t.trim().endsWith('ms') ? parseFloat(t) / 1000 : parseFloat(t) || 0)))
    return Math.round((secs(cs.transitionDuration) + secs(cs.transitionDelay)) * 1000)
  }
  const lift = () => {
    overlay.classList.add('is-revealing')
    later(() => overlay.classList.remove('is-entering', 'is-revealing'), liftMs() + LIFT_MARGIN)
  }

  // Lift on load
  const playEnter = () => {
    overlay.classList.add('is-entering')
    requestAnimationFrame(() => {
      requestAnimationFrame(lift)
    })
  }
  // Arriving from one of our own links: the head script has already painted
  // the sheet (html.pt-enter); swap it for the real overlay in the same
  // frame, then lift it.
  const root = document.documentElement
  const liftIn = () => {
    overlay.classList.add('is-entering')
    root.classList.remove('pt-enter')
    requestAnimationFrame(() => {
      requestAnimationFrame(lift)
    })
  }
  if (root.classList.contains('pt-enter')) {
    if (ring) {
      // The head-script sheet keeps covering until the WebGL opening has drawn
      // its first frame (it is loaded on demand); then the globe takes over
      // the cover and the ring opens. If it can't run, the old lift plays.
      const bg = getComputedStyle(root).getPropertyValue('--page-bg').trim() || '#000'
      const rb = mountRingBurst(document.body, { z: 9001, background: bg, fadeIn: 0.3 })
      const giveUp = window.setTimeout(() => rb.destroy(), 2500)
      rb.ready.then((ok) => {
        window.clearTimeout(giveUp)
        if (!ok) return liftIn()
        root.classList.remove('pt-enter')
        later(() => rb.burst({ duration: 1400 }), 380)
      })
    } else {
      liftIn()
    }
  }

  const isInternalNav = (link) => {
    if (!link) return false
    const href = link.getAttribute('href')
    if (!href) return false
    if (href.startsWith('#')) return false
    if (href.startsWith('mailto:') || href.startsWith('tel:')) return false
    if (link.target && link.target !== '_self') return false
    if (link.hasAttribute('download')) return false
    try {
      return new URL(href, window.location.href).origin === window.location.origin
    } catch {
      return false
    }
  }

  const onClick = (event) => {
    if (event.defaultPrevented || isModifiedClick(event)) return
    const link = closestFrom(event.target, 'a[href]')
    if (!isInternalNav(link)) return

    const url = new URL(link.getAttribute('href'), window.location.href)
    // Same page (hash-only navigation): no transition needed.
    if (url.pathname === window.location.pathname && url.search === window.location.search) return

    event.preventDefault()
    // Leaving the home page from a project card: make Back return to the
    // cards (a /work deep link) even when the page isn't kept in bfcache.
    if (link.closest('#work') && /^\/?$/.test(window.location.pathname)) {
      history.replaceState(history.state, '', '/work')
    }
    try {
      sessionStorage.setItem('sid:pt', '1') // the next page paints the sheet from its first frame
    } catch {
      /* storage blocked: the next page simply isn't pre-covered */
    }
    overlay.classList.add('is-leaving')
    later(() => {
      window.location.href = url.href
    }, LEAVE_DELAY)
  }

  // Back/forward cache returns: re-lift.
  const onPageShow = (event) => {
    if (event.persisted) {
      overlay.classList.remove('is-leaving')
      playEnter()
    }
  }

  const offs = [listen(window, 'click', onClick), listen(window, 'pageshow', onPageShow)]

  return () => {
    offs.forEach((off) => off())
    timers.forEach((id) => window.clearTimeout(id))
    overlay.remove()
  }
}
