import * as THREE from 'three'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

import { config, isDebug, debugMode, phoneQuery, prefersReducedMotion, useHeroPicture } from './config.js'
import { Experience } from './scene/Experience.js'
import { ModelLibrary } from './scene/ModelLibrary.js'
import { HeroRocket } from './scene/HeroRocket.js'
import { ParticleSystem, createLayout } from './particles/ParticleSystem.js'
import { makeLook } from './particles/dotLook.js'
import { AmbientParticles } from './particles/Ambient.js'
import { DotGrid } from './scene/DotGrid.js'
import { createViewVolume, frustumScale } from './particles/sampling.js'
import { COUNT, SCENE_COUNT, buildTarget } from './particles/targets.js'
import { SmoothScroll } from './scroll/SmoothScroll.js'
import { Choreography, SECTION_ORDER } from './scroll/Choreography.js'
import { TextReveal } from './scroll/TextReveal.js'
import { Cursor } from './cursor/Cursor.js'
import { MouseLens } from './cursor/MouseLens.js'
import { CursorDisc } from './cursor/CursorDisc.js'
import { initLoader, initSite } from './site/index.js'
import { SonarPulse } from './scroll/SonarPulse.js'

gsap.registerPlugin(ScrollTrigger)

const dev = import.meta.env.DEV

/** The section shapes, in scroll order (hero first). */
const SHAPE_NAMES = SECTION_ORDER.map((id) => config.sections[id].shape).filter(Boolean)
const HERO = 0 // index of the hero shape

/** Clean URLs that land somewhere down the home page (see vercel.json). */
const DEEP_LINKS = ['/work', '/highlights', '/about', '/contact']

/**
 * The home page: the site's own loading screen and behaviours, plus the
 * particle engine (launch scene → water → bubbles → submerged berg → sonar rings
 * → SID logo). Loaded by main.js right after the loading screen has started.
 */
export class App {
  async init() {
    window.__sidBooted = true // the head script's watchdog stands down
    try {
      await this._init()
    } catch (err) {
      this._recover(err)
    }
    return this
  }

  async _init() {
    // ── 1. The loading screen is already running (main.js started it before
    //       this bundle arrived); this hands back the same run. ──
    this.loader = initLoader()
    // The page itself stays hidden until the dust has gathered into the hero scene
    // (engine-side class; the loader owns `is-loading`).
    document.documentElement.classList.add('is-intro')
    this.header = document.querySelector('.site-header')
    this.nav = document.querySelector('.floating-nav')
    this.main = document.querySelector('main')
    this.footer = document.querySelector('.site-footer')
    this.cursor = new Cursor(document.querySelector('.cursor'))

    // A clean URL like /work (coming back from a case study) skips the entrance
    // and jumps straight to that section once everything is laid out.
    this.deepLinked = DEEP_LINKS.includes(location.pathname.replace(/\/$/, ''))

    // Always start at the top: the hero entrance + choreography assume it.
    // (ScrollTrigger keeps its own copy of the setting and would write 'auto'
    // back on every refresh, so it has to be told — the head script set it
    // before parsing too, so the browser never restores an old position.)
    ScrollTrigger.clearScrollMemory('manual')
    window.scrollTo(0, 0)

    // While loading, nothing on the page is reachable or scrollable.
    this._setPageInert(true)

    // ── 2. Smooth scroll + every behaviour of the original site
    //       (nav, drawer, sound, copy, card glow, routes, depth gauge…) ──
    this.scroll = new SmoothScroll()
    this.scroll.stop()
    this.introDone = new Promise((resolve) => (this._introDone = resolve))
    this.site = initSite({ page: 'home', scroll: this.scroll, ready: this.introDone })

    // ── 3. The ONE particle system, created before anything loads ──
    try {
      this._initScene()
    } catch (err) {
      // No WebGL (old device, disabled GPU, lost context…): keep the site
      // usable — the copy, menu and scrolling all still work.
      console.error('[webgl] scene failed to start — showing the page without 3D', err)
      this.experience?.destroy()
      this.experience = null
      this.particles = null
      document.documentElement.classList.add('no-webgl')
    }
    if (this.particles) document.documentElement.classList.add('has-webgl')

    // ── 4. Hero model first (priority), procedural stand-ins meanwhile ──
    if (this.particles) {
      this.manager = new THREE.LoadingManager()
      this.library = new ModelLibrary(COUNT, this.manager)
      this.library.trackManager()
      if (config.loading.preloadDraco) await this.library.ensureDraco({ preload: true })
      this.hero = this._loadHero() // starts the download right now
      // Every section gets its procedural shape; real models replace them as
      // they arrive (the hero first, the others after the intro). The hero and
      // the next shape are needed straight away; the rest are built one per
      // frame so the loading screen keeps animating on slow phones.
      for (let i = 0; i < SHAPE_NAMES.length; i++) {
        if (i > 1) await nextFrame()
        if (i === HERO && this.hero.shape) continue
        this.particles.setShape(i, this.library.procedural(SHAPE_NAMES[i]), { morph: false })
      }
      // A deep link lands on another section (/contact: the SID logo),
      // so the other models can't wait for the intro like they usually do:
      // they start now, under the loading screen.
      if (this.deepLinked) this.rest = this._loadRestInBackground()
    }

    // ── 5. Fonts + text splits ──
    keepHeroRows()
    await loadFonts()
    this.text = new TextReveal({ header: this.nav })

    // ── 6. Loading screen → hero entrance (or the reduced-motion shortcut) ──
    // The dust gathers into the hero scene when the loading screen ran (once per
    // visit, like the loading screen itself); repeat visits, deep links and
    // reduced motion fade straight in.
    const gather = this.particles && !prefersReducedMotion && !this.deepLinked && !this.loader.skipped
    // With the gathering, the hero starts forming in the loader's glimpse (from
    // its 50%, 2026-11-23); otherwise once the loader has gone.
    await (gather ? Promise.race([this.loader.peeked, this.loader.done]) : this.loader.done)
    // The loading screen only counts to 100 for ~1.5 s; give the hero picture a
    // little longer to arrive so the dust gathers into the real thing (if it
    // still isn't here, the procedural berg forms and the real one morphs in).
    // A deep link is leaving the hero anyway, so it doesn't wait.
    if (!this.deepLinked && this.hero && !this.hero.isReady() && !this.hero.hasFailed()) {
      await Promise.race([this.hero.promise, this.loader.done.then(() => wait(config.intro.heroGrace * 1000))])
    }
    if (gather) await this._formHero()
    else await this._quickStart()

    this._afterIntro()
    this._introDone()
  }

  /**
   * Something threw during start-up: never leave the page hidden, inert or
   * locked — show the plain site (its own behaviours keep working).
   */
  _recover(err) {
    console.error('[app] start-up failed — showing the page without the entrance', err)
    document.documentElement.classList.remove('is-intro', 'pt-enter')
    this._unlockInput()
    this._introDone?.()
  }

  _initScene() {
    this.experience = new Experience(document.querySelector('canvas.webgl'))
    const camera = this.experience.camera

    // Bottom layer: the fine dot grid (faded in with the hero)
    this.dotGrid = this.experience.add(new DotGrid())
    this.experience.scene.add(this.dotGrid.mesh)

    // Loose dots floating around the scene (not part of any model)
    this.ambient = this.experience.add(new AmbientParticles())
    this.experience.scene.add(this.ambient.points)

    // (a section's optional `style` — e.g. the hero picture's own colours — rides on its layout)
    // (…and its own dot-look values: the user's sphere numbers + its `look` overrides)
    const layouts = SECTION_ORDER.filter((id) => config.sections[id].shape).map((id) => createLayout({ ...config.sections[id].style, look: makeLook(config.sections[id].look) }))
    const scatter = createViewVolume(COUNT, config.scatter)
    this.particles = new ParticleSystem({ count: COUNT, total: SCENE_COUNT, layouts, scatter, camera })
    // One cursor lens for both: the ambient dots use the models' lens values
    this.ambient.shareLens(this.particles.material.uniforms)
    this.choreography = new Choreography({
      camera,
      particles: this.particles,
      ambient: this.ambient,
      layouts,
      scroll: this.scroll,
    })
    this.lens = new MouseLens({
      camera,
      particles: this.particles,
      choreography: this.choreography,
      scene: this.experience.scene,
    })

    // Order matters: choreography moves the camera + writes morph state,
    // particles read it, then the lens raycasts with this frame's camera.
    this.experience.add(this.choreography)
    // Light that fades with depth: the dot grid's glow follows the dive
    // (0 at the hero … 1 at contact). Runs after the choreography so it reads
    // this frame's section; the grid eases toward it on its own.
    this.experience.add({ update: () => this.dotGrid.setDepth(this.choreography.section / (SECTION_ORDER.length - 1)) })
    this.experience.add(this.particles)
    // The hero scene's rocket: a tiny craft with a star of light at the top
    // of the trail. After the particles: it reads this frame's placement.
    this.rocket = this.experience.add(new HeroRocket({
      particles: this.particles,
      camera,
      shape: HERO,
      look: () => config.models[SHAPE_NAMES[HERO]].rocket,
      pxPerUnit: () => this.choreography.pxPerUnit(HERO),
    }))
    this.experience.scene.add(this.rocket.object)
    this.experience.add(this.lens)
    // The faint disc trailing the cursor dot (follows the lens point, so after it)
    this.cursorDisc = this.experience.add(new CursorDisc({ lens: this.lens, cursor: this.cursor }))
    this.experience.scene.add(this.particles.points)

    // Until the hero forms, every particle waits as faint dust (under the loading screen).
    const parked = buildTarget({
      kind: 'scatter',
      name: 'initial parked',
      scatter,
      frustum: frustumScale(camera, new THREE.Vector2()),
    })
    this.particles.setTarget('A', { points: parked, visible: 0, white: 1 })
    this.particles.setTarget('B', { points: parked, visible: 0, white: 1 })

    if (isDebug) {
      import('./scene/Debug.js').then(({ Debug }) =>
        this.experience.add(
          new Debug({ experience: this.experience, particles: this.particles, choreography: this.choreography, mode: debugMode }),
        ),
      )
    }
  }

  /**
   * Starts downloading the hero model and returns a small status object:
   * progress (0..1 bytes), ready, failed.
   */
  _loadHero() {
    this._heroPicture = useHeroPicture()
    this._heroShapes = {} // one per picture, kept: turning a phone back and forth only samples each once
    const picture = this._heroPicture
    const hero = { bytes: 0, shape: null, failed: false }
    hero.progress = () => (hero.shape ? 1 : hero.bytes * 0.95)
    hero.isReady = () => !!hero.shape
    hero.hasFailed = () => hero.failed
    hero.promise = this.library
      .load(SHAPE_NAMES[HERO], { hero: true, onProgress: (p) => (hero.bytes = Math.max(hero.bytes, p)) })
      .then((shape) => {
        hero.shape = shape
        this._heroShapes[picture] = shape
        // If the procedural berg is already on screen this morphs smoothly
        // (config.intro.heroSwapDuration); otherwise it's just stored.
        this.particles.setShape(HERO, shape)
        // …and the picture's flow (the launch scene's streaming dots)
        this.particles.setFlow(HERO, config.models[SHAPE_NAMES[HERO]].flow)
        if (dev) console.info('[models] hero ready')
        this._matchHeroPicture() // (the screen may have turned meanwhile)
      })
      .catch((err) => {
        hero.failed = true
        console.error(`[models] hero ${config.models[SHAPE_NAMES[HERO]].url} failed to load — using the procedural ${SHAPE_NAMES[HERO]}`, err)
      })
    // The page swaps the hero's picture as the window changes shape (phone
    // turned, window resized); the dots, trail and rocket have to swap with it.
    this._phone = window.matchMedia(phoneQuery)
    this._onPhone = () => hero.shape && this._matchHeroPicture()
    this._phone.addEventListener('change', this._onPhone)
    return hero
  }

  /** Show the hero picture that belongs to the current screen shape. */
  async _matchHeroPicture() {
    const was = this._heroPicture
    const picture = useHeroPicture()
    if (picture === was) return
    this._heroPicture = picture
    const name = SHAPE_NAMES[HERO]
    try {
      const shape = (this._heroShapes[picture] ??= await this.library.load(name, { hero: true }))
      if (this._heroPicture !== picture) return // turned again while it loaded
      this.choreography.layouts[HERO].dotSize = config.sections.hero.style.dotSize
      this.particles.setShape(HERO, shape)
      this.particles.setFlow(HERO, config.models[name].flow)
    } catch (err) {
      console.error('[models] the other hero picture failed to load: keeping the current one', err)
      this._heroPicture = was
    }
  }

  /**
   * Hero entrance: as the loading screen wipes away, the waiting dust
   * gathers into the hero scene in one continuous motion (through the
   * full-screen scatter), and the headline reveals halfway through.
   */
  async _formHero() {
    const p = this.particles
    const c = config.intro
    const grow = this.choreography.intro
    // The scene starts as a point at its own centre — tiny, faint — and
    // grows out to full size; the headline rises line by line once it has
    // mostly formed, and the nav comes in last.
    grow.grow = 0
    p.enterScrollMode()
    this.ambient.material.uniforms.uAlpha.value = c.ambientAlpha
    // 1. The glimpse (2026-11-23, the user: from 50% a small hero inside the
    //    loader's ring, expanding toward 100%): while the loader is up, the
    //    scene follows its peek — a miniature, rocket and all, growing with
    //    the hole (0 → c.peekGrow).
    const early = document.documentElement.classList.contains('is-loading')
    if (early) {
      const follow = () => {
        const k = Math.min(1, 0.12 * gsap.ticker.deltaRatio())
        grow.grow += (c.peekGrow * this.loader.peekAmount - grow.grow) * k
        // (bright enough to read while it is small)
        grow.lit += (c.peekLit * this.loader.peekAmount - grow.lit) * k
        // (the ring — glimpse and burst — opens from the middle of the
        //  viewport, 2026-11-25 at the user's ask; it used to follow the
        //  scene's own centre, ~16% below the middle on a phone)
      }
      gsap.ticker.add(follow)
      await this.loader.done
      gsap.ticker.remove(follow)
    }
    // 2. The rest of the growth: straight on as the ring bursts open — or,
    //    if the hero only started after the loader had gone, after the dark
    //    beat that lets the ring clear the view.
    const delay = early ? 0 : c.growDelay
    let introDone
    await gsap
      .timeline()
      .to(grow, { grow: 1, duration: c.formDuration, ease: 'power3.out' }, delay)
      .to(this.ambient.material.uniforms.uAlpha, { value: config.ambient.alpha, duration: c.formDuration, ease: 'power1.inOut' }, delay)
      .call(() => (introDone = this._playIntro({ headerDelay: c.headerDelay })), null, delay + c.textDelay)
      // (the glimpse's brightness floor: no longer needed once it has grown)
      .to(grow, { lit: 0, duration: 0.6, ease: 'power1.out' }, delay + c.formDuration * 0.5)
    // the page can be used as soon as the scene has formed (the headline may
    // still be settling)
    this._unlockInput()
    await introDone
  }

  /** Reduced motion, a deep link, or no WebGL: straight to the hero. */
  async _quickStart() {
    if (this.particles) {
      this.particles.enterScrollMode() // hero shape (real if ready, else procedural)
      const canvas = this.experience.renderer.domElement
      gsap.fromTo(canvas, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'power1.out', clearProps: 'opacity' })
    }
    const intro = this._playIntro()
    this._unlockInput()
    // a deep link jumps away from the hero: don't hold it for the headline
    if (!this.deepLinked) await intro
  }

  /** Scrolling + keyboard back on (once; safe to call again). */
  _unlockInput() {
    if (this._unlocked) return
    this._unlocked = true
    // Wire every scroll-driven part BEFORE scrolling is handed back, so the
    // first wheel turn already morphs the particles and reveals the sections
    // (handing it back first left them frozen / blank for a second or two).
    this.choreography?.enableScroll()
    this.text?.enableScroll()
    // Testimonials: pulses run out through the sonar rings as the quotes arrive
    if (this.particles && !this.sonar) this.sonar = new SonarPulse({ particles: this.particles })
    ScrollTrigger.refresh()
    this._setPageInert(false)
    this.scroll?.start()
  }

  /** Hero copy: header + page fade in, headline reveals. */
  _playIntro({ headerDelay = 0 } = {}) {
    document.documentElement.classList.remove('is-intro')
    const fade = { opacity: 0, duration: prefersReducedMotion ? 0.4 : 0.9, ease: 'power1.out', clearProps: 'opacity' }
    gsap.from([this.main, this.footer].filter(Boolean), fade)
    if (this.header) gsap.from(this.header, { ...fade, delay: headerDelay })
    this.dotGrid?.show()
    return this.text.playIntro(0)
  }

  /** After the intro: unlock scrolling, cursor lens, scroll animations. */
  _afterIntro() {
    this._unlockInput()
    this.lens?.enable()

    // Late web fonts, images and video posters change the page height:
    // re-measure every scroll trigger (debounced to one refresh per burst).
    let pending = 0
    this._refreshSoon = () => {
      clearTimeout(pending)
      pending = setTimeout(() => ScrollTrigger.refresh(), 150)
    }
    document.fonts?.addEventListener('loadingdone', this._refreshSoon)
    this.main.querySelectorAll('img').forEach((img) => !img.complete && img.addEventListener('load', this._refreshSoon, { once: true }))
    this.main.querySelectorAll('video').forEach((v) => v.addEventListener('loadedmetadata', this._refreshSoon, { once: true }))
    ScrollTrigger.refresh()

    // Arrived on /work, /about…: jump there now that everything is measured,
    // and snap the particles + camera straight to that section's shape (no
    // fast-forward through the shapes in between). Only for a real deep
    // link: a nav click made during the entrance keeps its own scroll.
    if (this.deepLinked && this.site.goToInitialRoute()) {
      ScrollTrigger.update()
      this.choreography?.snap()
    }

    if (this.particles) this.rest ??= this._loadRestInBackground()
  }

  /**
   * The other section models, one at a time — after the hero is on screen,
   * or straight away for a deep link (see _init). Each replaces its
   * procedural stand-in (smoothly, if it's being viewed). Shapes that are
   * procedural by design (no url) are skipped.
   */
  async _loadRestInBackground() {
    const idle = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 800 }) : setTimeout(r, 200)))
    for (let i = 0; i < SHAPE_NAMES.length; i++) {
      const name = SHAPE_NAMES[i]
      if (i === HERO || !config.models[name].url) continue
      await idle()
      try {
        const shape = await this.library.load(name)
        this.particles.setShape(i, shape) // morphs only if that section is on screen
        if (dev) console.info(`[models] ${name} ready`)
      } catch {
        console.info(`[models] ${config.models[name].url} not available — keeping the procedural ${name}`)
      }
    }
    this.library.dispose()
  }

  _setPageInert(on) {
    for (const el of [this.header, this.main, this.footer]) if (el) el.inert = on
  }

  destroy() {
    this._phone?.removeEventListener('change', this._onPhone)
    document.fonts?.removeEventListener('loadingdone', this._refreshSoon)
    this.site?.destroy()
    this.cursor?.destroy()
    this.text?.destroy()
    this.sonar?.dispose()
    this.scroll?.destroy()
    // disposes every registered part: ambient particles, models, choreography,
    // lens, debug — plus the renderer itself
    this.experience?.destroy()
    ScrollTrigger.getAll().forEach((t) => t.kill())
  }
}

/**
 * The hero is a centred grid whose rows share its min-height. It used to have
 * three rows (headline, berg, mirrored headline); an invisible copy of the
 * headline keeps the third, so the copy and the gap under it (where the hero
 * scene's sea shows) sit where they did on phones.
 */
function keepHeroRows() {
  const h1 = document.querySelector('.hero-copy h1')
  const visual = document.querySelector('.hero-visual')
  if (!h1 || !visual || document.querySelector('.hero-row-spacer')) return
  const spacer = h1.cloneNode(true)
  spacer.removeAttribute('data-split')
  spacer.className = 'hero-row-spacer'
  spacer.setAttribute('aria-hidden', 'true')
  visual.after(spacer)
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()))

/** Explicitly request the web fonts (document.fonts.ready alone can resolve
 *  before the browser has even asked for them). Never blocks longer than 3s. */
async function loadFonts() {
  const faces = [
    '400 1em "Tiempos Headline"',
    '400 1em "Google Sans Flex"',
    '500 1em "Google Sans Flex"',
    '600 1em "Google Sans Flex"',
  ]
  const all = Promise.all(faces.map((f) => document.fonts.load(f)))
    .then(() => document.fonts.ready)
    .catch(() => {})
  // the whole wait is capped: a stalled font must never hold the page hidden
  // (late fonts re-split the text and refresh the scroll triggers anyway)
  await Promise.race([all, wait(3000)])
}
