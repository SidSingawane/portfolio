// Margin around the viewport inside which a loop counts as on screen, so it
// is already running again by the time it scrolls into view.
const ROOT_MARGIN = '120px 0px'

/**
 * Pause CSS loops while they are off screen. Each element matching
 * `selector` gets .is-offscreen whenever the box it lives in is outside the
 * viewport; the CSS for that class pauses its animation (containers.css),
 * and it resumes from the same frame when it comes back.
 *
 * The box observed is `closest(watch)`, not the animated element itself:
 * the memory rail is wider than the screen and slides sideways inside a
 * clipping window, so its own rect says little about whether it is seen.
 *
 * Starts as on screen (no class) until the first observation, so a missing
 * IntersectionObserver leaves everything running as before.
 *
 * @param {{ selector?: string, watch?: string }} [options]
 * @returns {() => void} destroy
 */
export function initPauseOffscreen({ selector = '.memory-rail', watch = '.memory-strip' } = {}) {
  if (!('IntersectionObserver' in window)) return () => {}
  const loops = Array.from(document.querySelectorAll(selector))
  if (!loops.length) return () => {}

  // Observed box → the loops it holds.
  const byBox = new Map()
  loops.forEach((loop) => {
    const box = loop.closest(watch) || loop.parentElement || loop
    if (!byBox.has(box)) byBox.set(box, [])
    byBox.get(box).push(loop)
  })

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const off = !entry.isIntersecting
        byBox.get(entry.target)?.forEach((loop) => loop.classList.toggle('is-offscreen', off))
      })
    },
    { rootMargin: ROOT_MARGIN },
  )
  byBox.forEach((_, box) => io.observe(box))

  return () => {
    io.disconnect()
    loops.forEach((loop) => loop.classList.remove('is-offscreen'))
  }
}
