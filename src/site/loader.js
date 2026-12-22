import { mountRingBurst } from './ringBurst.js'

/**
 * The site loader: a counter eases from 0 to 100 over a warp starfield
 * (warpField.js, after the user's 2026-11-23 reference: stars streaming out
 * of the centre, slowing into a calm field of dots; it replaced the dotted
 * sphere, and the Sid mark was removed at the user's request); then the
 * counter fades at 99%, the stars speed up, and a glowing ring bursts out of the centre and
 * sweeps past the screen edges, the page showing inside it (ringBurst.js —
 * after the reference recording the user shared on 2026-11-18; it replaced
 * the old upward wipe, which is still the fallback if the canvas can't run).
 *
 * Ported unchanged from the old script.js. The markup (.site-loader
 * [data-loader]), the inline head script that picks html.is-loading or
 * html.loader-skip before first paint, and the CSS all stay as they were;
 * only this behaviour moved here.
 *
 * - Shown on every fresh load and refresh of any page; skipped (by the head
 *   script) only when arriving through one of our own links, where the page
 *   transition covers the change, and under reduced motion.
 * - The count is time-driven: easeOutCubic to 100 over 1.5s, timed from the
 *   first frame the loader paints (the particle scene is set up right after
 *   initLoader(), and that start-up time must not count as progress).
 * - It leaves once the count reaches 99% (the user: the ring opens at 99%,
 *   straight out of the warp — no settling at 100) AND window.load has fired
 *   AND 0.9s have passed,
 *   or at 2.6s whatever happens, with a 3s timer as a backstop for hidden
 *   tabs (rAF is paused there).
 * - leave(): .is-bursting fades the counter and the ring opens;
 *   the node is removed once it has swept off screen, and finish() runs
 *   straight away so the page's reveals play inside the ring.
 * - finish(): removes html.is-loading and dispatches the window event 'loader:done'.
 * - The peek (2026-11-23, the user: "after 50% a glimpse of the hero inside the
 *   wave, expanding until 100%"): from PEEK_FROM the ring opens a small hole
 *   that widens with the count (ring.peek), and `peekAmount` (0..1) lets the
 *   home page grow a small hero scene inside it (app.js) — `peeked` resolves
 *   when it starts.
 */

const DONE_EVENT = 'loader:done'
const COUNT_MS = 1500
const MIN_MS = 900 // never flash by faster than this
const CAP_MS = 2600 // never hold the page longer than this
const LEAVE_AT = 0.99 // the ring opens when the count reaches this (99%)
const PEEK_FROM = 0.5 // the glimpse of the page opens at 50% and widens up to LEAVE_AT

// One loader per page: a second initLoader() call hands back the first run.
let instance = null

/**
 * Start the loading screen (call once, as early as possible).
 * @returns {{ done: Promise<void>, peeked: Promise<void>, peekAmount: number, skipped: boolean }}
 *   done resolves when finish() runs ('loader:done' has just been dispatched),
 *   immediately when the loader was skipped.
 */
export function initLoader() {
  if (instance) return instance

  const root = document.documentElement
  const loader = document.querySelector('[data-loader]')
  const skipped = !loader || root.classList.contains('loader-skip')

  let resolveDone
  const done = new Promise((resolve) => (resolveDone = resolve))
  let resolvePeeked
  const peeked = new Promise((resolve) => (resolvePeeked = resolve))
  // peekAmount: 0 before PEEK_FROM … 1 at LEAVE_AT (and once the loader has left)
  instance = { done, peeked, skipped, peekAmount: 0, setPeekCenter: () => {} }

  const finish = () => {
    instance.peekAmount = 1
    resolvePeeked()
    root.classList.remove('is-loading')
    window.dispatchEvent(new CustomEvent(DONE_EVENT))
    resolveDone()
  }

  // Nothing to run: arrived through our own link, reduced motion, or markup missing.
  // Still fire the event so the gated reveals are released.
  if (skipped) {
    if (loader) loader.remove()
    finish()
    return instance
  }

  const num = loader.querySelector('[data-loader-num]')
  // The stars + ring (WebGL, loaded on demand). Once its canvas has drawn,
  // it paints the cover itself, so the panel's own background steps aside
  // (.has-ring); if it isn't ready in time (or can't run), the old wipe plays.
  const ring = mountRingBurst(loader, { z: 0, stars: true, background: getComputedStyle(loader).backgroundColor || '#050505' })
  // where the glimpse opens (uv, 0..1 from the bottom-left): the page can
  // centre it on what it shows there (app.js: the hero scene's own centre)
  instance.setPeekCenter = (x, y) => ring.center(x, y)
  ring.ready.then((ok) => {
    if (ok && !left) loader.classList.add('has-ring')
  })
  let started = performance.now() // re-set on the first painted frame below
  let pageLoaded = document.readyState === 'complete'
  let counted = false
  let left = false

  window.addEventListener(
    'load',
    () => {
      pageLoaded = true
    },
    { once: true },
  )

  const leave = () => {
    if (left) return
    left = true
    if (loader.classList.contains('has-ring')) {
      loader.classList.add('is-bursting')
      // sound.js plays the loader swell on this, if audio is already unlocked
      window.dispatchEvent(new CustomEvent('loader:burst'))
      // Drop it from the DOM once the ring has swept off screen, so it can
      // never intercept anything later.
      ring.burst({ duration: 1700 }).then(() => loader.remove())
    } else {
      ring.destroy()
      loader.classList.add('is-done')
      window.setTimeout(() => loader.remove(), 700)
    }
    finish()
  }

  const maybeLeave = () => {
    const elapsed = performance.now() - started
    if (elapsed >= CAP_MS) {
      leave()
      return
    }
    if (counted && pageLoaded && elapsed >= MIN_MS) leave()
  }

  // easeOutCubic approximates a bounce-free spring: fast at first,
  // settling into 100 rather than arriving at a constant rate.
  const ease = (t) => 1 - Math.pow(1 - t, 3)

  const tick = (now) => {
    const t = Math.min((now - started) / COUNT_MS, 1)
    // the count: until the page has loaded it waits at 98; it reaches 99 and
    // the ring opens in the same moment (it never shows 100 — no settling)
    const cap = Math.round(LEAVE_AT * 100) - (pageLoaded ? 0 : 1)
    const shown = Math.min(Math.round(ease(t) * 100), cap)
    if (num) num.textContent = String(shown)
    // the glimpse: from PEEK_FROM, widening with the (unrounded) count
    const level = Math.min(ease(t), cap / 100)
    const k = Math.min(1, Math.max(0, (level - PEEK_FROM) / (LEAVE_AT - PEEK_FROM)))
    const peekAmount = k * k * (3 - 2 * k)
    if (!left && peekAmount > 0) {
      instance.peekAmount = peekAmount
      ring.peek(peekAmount)
      resolvePeeked()
    }
    if (shown >= Math.round(LEAVE_AT * 100)) counted = true
    maybeLeave()
    if (!left) requestAnimationFrame(tick)
  }

  requestAnimationFrame((now) => {
    started = now
    loader.classList.add('is-in')
    requestAnimationFrame(tick)
  })

  // Hard backstop independent of rAF, which a hidden tab suspends.
  window.setTimeout(leave, CAP_MS + 400)

  return instance
}

/**
 * Resolves once the loader is out of the way: when it finishes, or right
 * away if it is not running (skipped, or html.is-loading already gone).
 */
export function whenLoaderDone() {
  if (instance) return instance.done
  if (!document.documentElement.classList.contains('is-loading')) return Promise.resolve()
  return new Promise((resolve) => window.addEventListener(DONE_EVENT, () => resolve(), { once: true }))
}
