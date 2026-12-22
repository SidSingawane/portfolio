/**
 * Ring burst — the opening used by the loading screen and by the arrival on
 * a case study: on the loader a warp starfield (warpField.js) streams out of
 * the centre and slows into a calm field of dots, then a glowing, crackling
 * ring bursts out of the centre and sweeps past the screen edges,
 * the page showing inside it (after the reference recording the user shared
 * on 2026-11-18 and the reveal on shopify.com/editions/winter2026).
 *
 * The WebGL part (three.js + postprocessing: the stars, a reveal shader and
 * bloom) lives in revealGL.js and is loaded on demand, so the loader's own
 * first paint never waits for it. Until it is ready, whatever already covers
 * the page (the loader panel, the arrival sheet) keeps covering it.
 *
 *   const rb = mountRingBurst(parent, { z: 0 })
 *   if (await rb.ready) await rb.burst({ duration: 1600 })   // canvas removed at the end
 *
 * `ready` resolves false if WebGL can't run; the callers then fall back to
 * their old exits (the wipe, the lift).
 */
export function mountRingBurst(parent, opts = {}) {
  let gl = null
  let dead = false
  const ready = import('./revealGL.js')
    .then((m) => {
      if (dead) return false
      gl = m.createRevealGL(parent, opts)
      return true
    })
    .catch((err) => {
      console.warn('[ringBurst] falling back:', err)
      return false
    })
  return {
    ready,
    /** Open the ring. Resolves (and removes the canvas) once it has swept off screen. */
    burst({ duration = 1600 } = {}) {
      return gl ? gl.burst(duration / 1000) : Promise.resolve()
    },
    /** Where the hole opens (uv, 0..1 from the bottom-left; the middle by default). */
    center(x, y) {
      gl?.center(x, y)
    },
    /** Before the burst: a small hole with the page inside, 0 = closed … 1 = its widest (revealGL PEEK_R). */
    peek(amount) {
      gl?.peek(amount)
    },
    destroy() {
      dead = true
      gl?.destroy()
    },
  }
}
