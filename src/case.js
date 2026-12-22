// Entry of the four case-study pages. Kept tiny on purpose: the loading
// screen starts the moment this small chunk runs, while the particle scene
// (three.js, GSAP, Lenis) is still downloading behind it.
// The pages keep the original site's layout + styles; the engine adds only
// its cursor (cursor.css) and the canvas rules in case-particles.css.

import { initLoader } from './site/loader.js'

initLoader()

import('./case/CasePage.js')
  .then(({ CasePage }) => {
    const page = new CasePage()
    if (import.meta.env.DEV) window.__case = page // handy in the browser console
    page.init()
    if (import.meta.hot) import.meta.hot.dispose(() => page.destroy())
  })
  .catch((err) => {
    // The scene couldn't load (network error, very old browser): the page
    // itself is complete without it — just make sure nothing stays hidden.
    console.error('[case] the particle scene failed to load', err)
    document.documentElement.classList.remove('js', 'pt-enter')
  })
