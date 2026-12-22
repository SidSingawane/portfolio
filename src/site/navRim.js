import { listen, hoverFinePointer, reducedMotion } from './env.js'

// Distance below the pill at which the highlight has fully faded out.
const FALLOFF = 260

/**
 * Nav specular rim: the scrolled nav pill's 1px edge carries a conic
 * highlight whose angle tracks the cursor, so the bar reads as a lit glass
 * object. Writes two custom properties on .floating-nav and nothing else:
 *   --rim-angle  atan2 of the pointer around the pill centre (+90deg, since
 *                conic-gradient starts at 12 o'clock and atan2 at 3)
 *   --rim-on     0..1, fading out over 260px below the pill
 * No layout reads per move: the pill's rect only changes on resize or when
 * the scrolled state flips, so it is measured then. Only while
 * .site-header.is-scrolled (see header.js). Hover-capable fine pointers,
 * motion allowed.
 * @returns {() => void} destroy
 */
export function initNavRim() {
  const header = document.querySelector('.site-header')
  const nav = document.querySelector('.floating-nav')
  if (!header || !nav) return () => {}
  if (!hoverFinePointer() || reducedMotion()) return () => {}

  let rect = nav.getBoundingClientRect()
  let scrolledWas = null
  let lastAngle = null
  let lastOn = null

  const measure = () => {
    rect = nav.getBoundingClientRect()
  }

  // Re-measure only on the state flip, not on every scroll event: the
  // pill's geometry is otherwise fixed.
  const onScroll = () => {
    const scrolled = header.classList.contains('is-scrolled')
    if (scrolled !== scrolledWas) {
      scrolledWas = scrolled
      measure()
    }
  }

  const onMove = (event) => {
    if (!header.classList.contains('is-scrolled')) {
      if (lastOn !== 0) {
        lastOn = 0
        nav.style.setProperty('--rim-on', '0')
      }
      return
    }
    if (!rect.width) measure()

    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const angle = Math.round((Math.atan2(event.clientY - cy, event.clientX - cx) * 180) / Math.PI) + 90
    if (angle !== lastAngle) {
      lastAngle = angle
      nav.style.setProperty('--rim-angle', angle + 'deg')
    }

    const below = Math.max(0, event.clientY - rect.bottom)
    const on = Math.round((1 - Math.min(below / FALLOFF, 1)) * 20) / 20
    if (on !== lastOn) {
      lastOn = on
      nav.style.setProperty('--rim-on', String(on))
    }
  }

  const onLeave = () => {
    if (lastOn === 0) return
    lastOn = 0
    nav.style.setProperty('--rim-on', '0')
  }

  const offs = [
    listen(window, 'resize', measure, { passive: true }),
    listen(window, 'scroll', onScroll, { passive: true }),
    listen(document, 'pointermove', onMove, { passive: true }),
    // The old script listened on `document`, which never receives
    // pointerleave; the root element does, so the rim now really fades
    // when the pointer leaves the window.
    listen(document.documentElement, 'pointerleave', onLeave, { passive: true }),
  ]

  return () => {
    offs.forEach((off) => off())
    nav.style.removeProperty('--rim-angle')
    nav.style.removeProperty('--rim-on')
  }
}
