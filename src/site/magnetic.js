import { finePointer, reducedMotion } from './env.js'

// Extends the magnetic set without touching every HTML page.
const EXTRA = ['.project-link', '.footer-social-link', '.nav-toggle', '.mobile-drawer-cta']

// The press (site.css: :active nudges the individual translate / scale
// properties) keeps its own timing: the inline transition below replaces
// the stylesheet's whole list, so it has to carry these two along.
const PRESS = 'translate var(--press-ms, 140ms) var(--ease-out), scale var(--press-ms, 140ms) var(--ease-out)'

/**
 * Magnetic CTAs: .magnetic elements (plus the EXTRA selectors, which get
 * the class here) lean toward the pointer by up to 6px (3px for the wide
 * footer rows, so they don't drift off-grid), and ease back on leave (no overshoot).
 * Inline transform/transition only. Fine pointers, motion allowed.
 *
 * Owns the inline `transform` of these elements: nothing else (GSAP
 * included) should animate transform on them.
 * @returns {() => void} destroy
 */
export function initMagnetic() {
  if (!finePointer() || reducedMotion()) return () => {}

  const added = []
  document.querySelectorAll(EXTRA.join(',')).forEach((el) => {
    if (!el.classList.contains('magnetic')) {
      el.classList.add('magnetic')
      added.push(el)
    }
  })

  const cleanups = []
  document.querySelectorAll('.magnetic').forEach((el) => {
    const MAX_SHIFT = el.classList.contains('footer-social-link') ? 3 : 6

    const onMove = (event) => {
      const rect = el.getBoundingClientRect()
      const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)
      const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)
      el.style.transition = `transform 80ms linear, ${PRESS}`
      el.style.transform = `translate3d(${(dx * MAX_SHIFT).toFixed(1)}px, ${(dy * MAX_SHIFT).toFixed(1)}px, 0)`
    }
    const onLeave = () => {
      el.style.transition = `transform 360ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)), ${PRESS}`
      el.style.transform = ''
    }

    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    cleanups.push(() => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
      el.style.transition = ''
      el.style.transform = ''
    })
  })

  return () => {
    cleanups.forEach((fn) => fn())
    added.forEach((el) => el.classList.remove('magnetic'))
  }
}
