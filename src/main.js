// Home page entry. Kept tiny on purpose: the loading screen starts the moment
// this small chunk runs, while the particle engine (three.js, GSAP, Lenis —
// most of the page's JavaScript) is still downloading behind it.

import { initLoader } from './site/loader.js'

initLoader()

import('./app.js')
  .then(({ App }) => {
    const app = new App()
    if (import.meta.env.DEV) window.__app = app // handy in the browser console
    app.init()
    if (import.meta.hot) import.meta.hot.dispose(() => app.destroy())
  })
  .catch((err) => {
    // The engine couldn't load (network error, very old browser): show the
    // plain page instead of keeping it hidden behind the entrance.
    console.error('[app] the particle engine failed to load', err)
    document.documentElement.classList.remove('is-intro', 'js', 'pt-enter')
  })
