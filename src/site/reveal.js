/**
 * Reveal & stagger on scroll (the old site's system, CSS unchanged):
 *   [data-reveal]           fades/rises in when it enters the viewport
 *   [data-stagger] > *      children do the same one after another; each
 *                           child gets --si = its index for the delay
 * Both get .is-visible once, then are no longer watched. html.js switches
 * on the hidden "before" state in the CSS (.js [data-reveal] …), so it is
 * added here: without this module nothing hides.
 *
 * Nothing starts until `gate` resolves (the loader / particle intro, see
 * index.js), because a reveal that fires behind a covering screen is spent
 * by the time it lifts. Then the first two items, if they are above the
 * fold, show one frame later (so word splits made in the same tick still
 * get to animate), and the rest as they scroll in.
 *
 * threshold 0 + a -8% bottom margin: fires the moment any pixel enters the
 * upper 92% of the viewport. A percentage threshold never fires for
 * sections taller than the viewport (one case-study section is ~4600px).
 * Reduced motion: the CSS shows everything; without IntersectionObserver,
 * everything is shown at once.
 *
 * @param {{ gate: Promise<void> }} options
 * @returns {() => void} destroy
 */
export function initReveals({ gate }) {
  document.documentElement.classList.add('js')

  const items = Array.from(document.querySelectorAll('[data-reveal], [data-stagger]'))

  document.querySelectorAll('[data-stagger]').forEach((group) => {
    Array.from(group.children).forEach((child, index) => child.style.setProperty('--si', index))
  })

  if (!('IntersectionObserver' in window)) {
    items.forEach((item) => item.classList.add('is-visible'))
    return () => {}
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        entry.target.classList.add('is-visible')
        observer.unobserve(entry.target)
      })
    },
    { threshold: 0, rootMargin: '0px 0px -8% 0px' },
  )

  let destroyed = false
  let raf = 0

  const begin = () => {
    if (destroyed) return
    items.forEach((item) => observer.observe(item))
    raf = requestAnimationFrame(() => {
      items.forEach((item, index) => {
        // Only when it really is above the fold. The old markup's first two
        // were the hero and #work; on the particle home page the sections
        // are no longer reveal items (their headings rise on their own,
        // TextReveal.js), so the first ones are grids far below, and
        // forcing them would spend their reveal before anyone scrolls there.
        if (index < 2 && item.getBoundingClientRect().top < window.innerHeight) item.classList.add('is-visible')
      })
    })
  }
  Promise.resolve(gate).then(begin, begin)

  return () => {
    destroyed = true
    cancelAnimationFrame(raf)
    observer.disconnect()
  }
}
