const CLEAN_PATH = /^\/[a-z-]+$/

/**
 * Scroll spy (home only): nav links reflect the section in view.
 *
 * Nav links use clean paths (/work, /highlights, /about); each maps to the
 * section with that id. The drawer links point at the same paths, so they
 * carry the same aria-current="true" (mobile visitors get wayfinding too).
 *
 * Every section of the page is watched, not only the ones with a link: the
 * hero, the testimonials (#soundings) and #contact have no nav item, so
 * while one of them is the section in view NO link is current (otherwise
 * "About" would stay lit all the way down to the footer).
 *
 * One IntersectionObserver with a band from 30% to 45% down the viewport.
 * The band's occupants are tracked and ONE winner is resolved, the deepest
 * section that has entered it, so two overlapping sections never make the
 * active link flicker. While the band sits in the gap between two sections
 * the last winner stays. IntersectionObserver works unchanged under Lenis,
 * which scrolls the real window.
 * @returns {() => void} destroy
 */
export function initScrollSpy() {
  const navLinks = Array.from(document.querySelectorAll('.nav-links a')).filter((a) =>
    CLEAN_PATH.test(a.getAttribute('href') || ''),
  )
  if (!navLinks.length || !('IntersectionObserver' in window)) return () => {}

  const idFor = (a) => a.getAttribute('href').slice(1) // "/work" -> "work"
  const linked = new Set(navLinks.map(idFor))
  // Page order matters: the winner is the last one in the band.
  const sections = Array.from(document.querySelectorAll('main section[id]'))
  if (!sections.some((section) => linked.has(section.id))) return () => {}

  const drawerLinks = Array.from(document.querySelectorAll('.mobile-drawer-link')).filter((a) =>
    CLEAN_PATH.test(a.getAttribute('href') || ''),
  )
  const markable = navLinks.concat(drawerLinks)

  // `id` of a section without a link (or null) clears every link.
  const setActive = (id) => {
    markable.forEach((a) => {
      if (id && idFor(a) === id) a.setAttribute('aria-current', 'true')
      else a.removeAttribute('aria-current')
    })
  }

  const inBand = new Set()
  let activeId = null

  const resolveActive = () => {
    let winner = null
    sections.forEach((section) => {
      if (inBand.has(section.id)) winner = section.id
    })
    if (winner && winner !== activeId) {
      activeId = winner
      setActive(linked.has(winner) ? winner : null)
    }
  }

  const spyObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) inBand.add(entry.target.id)
        else inBand.delete(entry.target.id)
      })
      resolveActive()
    },
    { rootMargin: '-30% 0px -55% 0px', threshold: 0 },
  )
  sections.forEach((section) => spyObserver.observe(section))

  return () => {
    spyObserver.disconnect()
    markable.forEach((a) => a.removeAttribute('aria-current'))
  }
}
