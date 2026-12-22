import { listen, isModifiedClick, closestFrom } from './env.js'
import { NAV_OFFSET, elementY, scrollToY, focusTarget } from './scrolling.js'

/**
 * Same-page anchor links (the case-study table of contents, the skip link):
 * smooth-scroll through the engine's SmoothScroll instead of the browser's
 * native jump. With Lenis running the native jump is instant (Lenis turns
 * CSS smooth scrolling off), so without this the ToC would snap.
 *
 * - Offset: the target's own CSS scroll-margin-top when it has one (the
 *   case-study sections use 100px, which is what the native jump used to
 *   honour), otherwise the 90px nav clearance.
 * - The URL gets the #hash (pushState), as a native anchor click would.
 * - Focus moves to the target so keyboard and screen-reader users continue
 *   from there (the native jump only moved the sequential-focus start point).
 * - Left alone: bare '#' links, links to other pages, target/download links,
 *   modified clicks, the engine's own [data-scroll-to] links, and anything
 *   already handled (defaultPrevented).
 *
 * @param {{ scroll?: object }} options
 * @returns {() => void} destroy
 */
export function initAnchors({ scroll } = {}) {
  const onClick = (event) => {
    if (event.defaultPrevented || isModifiedClick(event)) return
    const a = closestFrom(event.target, 'a[href]')
    if (!a || a.hasAttribute('data-scroll-to') || a.hasAttribute('download')) return
    if (a.target && a.target !== '_self') return
    const href = a.getAttribute('href')
    if (!href || href.indexOf('#') === -1) return

    let url
    let id
    try {
      url = new URL(href, window.location.href)
      id = decodeURIComponent(url.hash.slice(1))
    } catch {
      return
    }
    const here = window.location
    if (url.origin !== here.origin || url.pathname !== here.pathname || url.search !== here.search) return
    if (!id) return // a bare '#' keeps its native behaviour
    const target = document.getElementById(id)
    if (!target) return

    event.preventDefault()
    scrollToY(scroll, elementY(target, anchorOffset(target)))
    if (here.hash !== url.hash) history.pushState(null, '', url.hash)
    focusTarget(target)
  }

  return listen(document, 'click', onClick)
}

/** The element's scroll-margin-top if it sets one, else the nav clearance. */
function anchorOffset(el) {
  const margin = parseFloat(getComputedStyle(el).scrollMarginTop)
  return margin > 0 ? margin : NAV_OFFSET
}
