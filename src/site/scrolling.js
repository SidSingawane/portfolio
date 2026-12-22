/**
 * Scrolling helpers for the router and the in-page anchors.
 *
 * Every programmatic scroll goes through the engine's SmoothScroll, so Lenis
 * animates it (a raw window.scrollTo would make Lenis snap). The target is
 * always passed as a NUMBER, worked out exactly the way the old site did it
 * (element top + current scroll − offset). Passing the element itself would
 * let Lenis also subtract the element's CSS scroll-margin-top (130px on
 * .section), stacking it on top of the nav offset, while the native fallback
 * would not, so the two modes would land in different places.
 */

/** Clearance for the floating nav pill (the old script's NAV_OFFSET). */
export const NAV_OFFSET = 90

/** The current scroll position: Lenis' value when it runs, else the window's. */
export function currentScroll(scroll) {
  const y = scroll ? scroll.scroll : undefined
  return typeof y === 'number' && Number.isFinite(y) ? y : window.scrollY
}

/**
 * Document-space top of an element, minus `offset`, never above the page.
 * Measured from the layout (offsetTop chain), not the painted rect: a section
 * that hasn't revealed yet is still shifted down by its reveal transform, and
 * the jump would land that far short once it settles.
 */
export function elementY(el, offset = NAV_OFFSET) {
  let top = 0
  for (let node = el; node; node = node.offsetParent) top += node.offsetTop
  return Math.max(0, top - offset)
}

/**
 * Scroll to a pixel position.
 * - smooth: the engine's SmoothScroll (Lenis, or the browser under reduced
 *   motion, where SmoothScroll jumps instead)
 * - immediate: a jump. Works even while Lenis is stopped (e.g. the intro has
 *   not handed scrolling back yet), which a plain lenis.scrollTo ignores.
 */
export function scrollToY(scroll, y, { immediate = false } = {}) {
  const top = Math.max(0, y)
  const lenis = scroll ? scroll.lenis : null

  // Lenis clamps every target to its CACHED page height, refreshed only
  // 250ms after a resize. Right after the intro (ScrollTrigger.refresh, a
  // late font re-split) that cache can be short, and a jump to /contact
  // would stop above the section. Re-measure first: one cheap read.
  if (lenis && typeof lenis.resize === 'function') lenis.resize()

  if (immediate) {
    if (lenis) lenis.scrollTo(top, { immediate: true, force: true })
    // 'instant', not 'auto': 'auto' defers to CSS scroll-behavior, which may be smooth.
    else window.scrollTo({ top, behavior: 'instant' })
    return
  }

  if (scroll && typeof scroll.scrollTo === 'function') {
    scroll.scrollTo(top)
    return
  }
  window.scrollTo({ top, behavior: 'smooth' })
}

/**
 * Move keyboard focus to a scroll target, so Tab continues from there and
 * screen readers announce it. Elements that are not focusable get a
 * temporary tabindex="-1" (removed again on blur, so a later mouse click
 * inside a section does not keep focusing the whole section).
 */
export function focusTarget(el) {
  if (!el || typeof el.focus !== 'function') return
  const focusable = el.matches('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]')
  if (!focusable) {
    el.setAttribute('tabindex', '-1')
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true })
  }
  el.focus({ preventScroll: true })
}
