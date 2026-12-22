import { matches, reducedMotion } from './env.js'

/**
 * "Get in touch" in the nav gets the liquid-metal ring (metal-fx, chromatic
 * preset) — a real-time WebGL ring + wandering halo around the pill.
 *
 * metal-fx is a React component, so React, ReactDOM and metal-fx are loaded
 * on demand (their own chunk, after the page is up) and mounted just around
 * this one button. The original <a> element is MOVED into the effect, not
 * re-created, so its link, sound, magnetic pull, cursor sizing and route
 * handling all keep working. If anything fails (no WebGL2, the chunk can't
 * load) the plain button simply stays as it is.
 *
 * Only where the button shows (wider than 820px — the mobile drawer has its
 * own CTA). Reduced motion: the ring is drawn but holds still.
 * @returns {() => void} destroy
 */
export function initMetalCta() {
  const cta = document.querySelector('.nav-cta')
  if (!cta || !matches('(min-width: 821px)') || !hasWebGL2()) return () => {}

  let root = null
  let host = null
  let observer = null
  let cancelled = false

  Promise.all([import('react'), import('react-dom/client'), import('metal-fx')])
    .then(([React, ReactDOM, { MetalFx }]) => {
      if (cancelled) return
      const { createElement: h, useLayoutEffect, useRef } = React
      // a placeholder where the button sits, so the nav's layout doesn't move
      host = document.createElement('span')
      host.className = 'metal-cta'
      cta.before(host)

      function Slot() {
        const slot = useRef(null)
        // adopt the real button into the effect's host element
        useLayoutEffect(() => {
          slot.current.appendChild(cta)
        }, [])
        return h('span', { ref: slot, className: 'metal-cta__slot' })
      }

      root = ReactDOM.createRoot(host)
      root.render(
        h(MetalFx, { preset: 'chromatic', variant: 'button', theme: 'dark', strength: 1, borderRadius: 20, paused: reducedMotion() }, h(Slot)),
      )
      document.documentElement.classList.add('has-metal-cta')

      // The ring and halo canvases are pure decoration: keep them out of the
      // accessibility tree. metal-fx creates them after mount (and may swap
      // them), so tag any canvas that shows up inside the host.
      const hideCanvases = () =>
        host.querySelectorAll('canvas:not([aria-hidden])').forEach((c) => c.setAttribute('aria-hidden', 'true'))
      observer = new MutationObserver(hideCanvases)
      observer.observe(host, { childList: true, subtree: true })
      hideCanvases()
    })
    .catch((err) => console.warn('[metal-cta] liquid-metal effect unavailable — keeping the plain button', err))

  return () => {
    cancelled = true
    observer?.disconnect()
    if (host) {
      host.before(cta) // put the button back where it was
      root?.unmount()
      host.remove()
    }
    document.documentElement.classList.remove('has-metal-cta')
  }
}

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}
