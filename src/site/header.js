import { listen } from './env.js'

/**
 * Header scroll state: .site-header gets .is-scrolled once the page has
 * moved 40px, which turns the full-width bar into the floating pill.
 *
 * window.scrollY is right under Lenis too: Lenis scrolls the real window,
 * so native scroll events keep firing (once per smoothed frame).
 * @returns {() => void} destroy
 */
export function initHeader() {
  const header = document.querySelector('.site-header')
  if (!header) return () => {}

  const update = () => header.classList.toggle('is-scrolled', window.scrollY > 40)
  update()
  return listen(window, 'scroll', update, { passive: true })
}
