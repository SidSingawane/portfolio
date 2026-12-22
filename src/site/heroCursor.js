import { listen, finePointer, reducedMotion } from './env.js'

const IN_HERO_CLASS = 'cursor-in-hero'

/**
 * Hero "You" cursor: inside .hero the pointer is shown as the blue cursor
 * with its "You" tag (.hero-cursor) instead of the engine's inverting dot.
 *
 * .hero-cursor is moved with translate3d relative to the hero on every
 * mouse move (no easing, it IS the pointer there) and given opacity 1 on
 * enter, cleared on leave (the CSS :hover rule shows it too). While the
 * pointer is inside, html gets .cursor-in-hero, which the stylesheet uses to
 * hide the engine's dot. Fine pointers, motion allowed; otherwise it is
 * hidden outright.
 * @returns {() => void} destroy
 */
export function initHeroCursor() {
  const hero = document.querySelector('.hero')
  const heroCursor = hero ? hero.querySelector('.hero-cursor') || document.querySelector('.hero-cursor') : null
  if (!hero || !heroCursor) return () => {}
  if (!finePointer() || reducedMotion()) {
    // Not following the pointer, so never show it: otherwise .hero:hover
    // (stuck on after a tap on a tablet; the ?reduced-motion dev flag, which
    // the CSS media query doesn't see) shows the blue cursor parked at the
    // hero's top-left corner.
    heroCursor.style.display = 'none'
    return () => heroCursor.style.removeProperty('display')
  }

  const root = document.documentElement

  const update = (event) => {
    const rect = hero.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    heroCursor.style.transform = `translate3d(${x}px, ${y}px, 0)`
  }

  const onEnter = (event) => {
    update(event)
    heroCursor.style.opacity = '1'
    root.classList.add(IN_HERO_CLASS)
  }

  const onLeave = () => {
    heroCursor.style.opacity = ''
    root.classList.remove(IN_HERO_CLASS)
  }

  const offs = [
    listen(hero, 'mouseenter', onEnter),
    listen(hero, 'mousemove', update),
    listen(hero, 'mouseleave', onLeave),
  ]

  return () => {
    offs.forEach((off) => off())
    onLeave()
    heroCursor.style.transform = ''
  }
}
