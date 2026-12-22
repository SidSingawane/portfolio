import gsap from 'gsap'

/**
 * Small helpers shared by the site behaviours (src/site/*).
 *
 * Nothing here touches the DOM at import time: every media query is read
 * when a feature starts, which is what the old script did (it read them
 * once at load) and keeps every module safe to import anywhere.
 */

/** True when the media query matches right now. */
export function matches(query) {
  return typeof window !== 'undefined' && !!window.matchMedia?.(query).matches
}

/**
 * prefers-reduced-motion. The ?reduced-motion URL flag is the engine's dev
 * switch (see config.js); honouring it too keeps the site behaviours in step
 * with the engine (Lenis off ⇄ these effects off) while testing.
 */
export function reducedMotion() {
  if (matches('(prefers-reduced-motion: reduce)')) return true
  try {
    return new URLSearchParams(window.location.search).has('reduced-motion')
  } catch {
    return false
  }
}

/** A mouse / trackpad / pen: the only pointers the hover effects make sense for. */
export const finePointer = () => matches('(pointer: fine)')

/** Fine pointer that can also hover (card glow and nav rim need both). */
export const hoverFinePointer = () => matches('(hover: hover) and (pointer: fine)')

/** addEventListener that hands back its own remover, so destroy() stays one line per listener. */
export function listen(target, type, fn, options) {
  if (!target) return () => {}
  target.addEventListener(type, fn, options)
  return () => target.removeEventListener(type, fn, options)
}

/**
 * Run fn once on the next GSAP tick, the frame loop the engine already runs
 * (Three.js, Lenis and GSAP share it). Returns a cancel function.
 * Note: if the ticker had gone to sleep (GSAP's autoSleep, nothing else
 * running), waking it runs fn synchronously, inside this call. Callers keep
 * their own "scheduled" flag, set before calling, rather than relying on
 * the returned function being assigned first.
 */
export function nextFrame(fn) {
  const wrapped = gsap.ticker.add(fn, true)
  return () => gsap.ticker.remove(wrapped)
}

/** A click the browser would treat as "open somewhere else" or not a plain click at all. */
export function isModifiedClick(event) {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
}

/** closest() that tolerates targets without it (document, text nodes in synthetic events). */
export function closestFrom(target, selector) {
  return target && typeof target.closest === 'function' ? target.closest(selector) : null
}
