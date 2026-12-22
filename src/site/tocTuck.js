import { NAV_OFFSET } from './scrolling.js'

/**
 * Case studies: the sticky contents rail (.cs-toc) fades out once the end of
 * the article starts pushing it up, instead of sliding up behind the
 * floating nav and showing around its edges (found in the 2026-12-05 site
 * audit). It comes back as soon as it has room again.
 *
 * An IntersectionObserver whose box starts just under the nav: when the
 * rail's top edge crosses that line it is being pushed out, so it tucks.
 * (A rail lower down that is merely cut off by the bottom of the viewport
 * does not count: only the top edge decides.)
 * @returns {() => void} destroy
 */
export function initTocTuck() {
  const toc = document.querySelector('.cs-toc')
  if (!toc || !('IntersectionObserver' in window)) return () => {}

  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry || !entry.rootBounds) return
      const pushedUp = entry.boundingClientRect.top < entry.rootBounds.top - 0.5
      toc.classList.toggle('is-tucked', pushedUp)
    },
    { rootMargin: `-${NAV_OFFSET}px 0px 0px 0px`, threshold: [0, 0.25, 0.5, 0.75, 0.98, 1] },
  )
  observer.observe(toc)

  return () => {
    observer.disconnect()
    toc.classList.remove('is-tucked')
  }
}
