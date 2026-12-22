import * as THREE from 'three'
import gsap from 'gsap'
import { config } from '../config.js'

/**
 * Owns the WebGL basics: renderer, scene, camera, resize and the render loop.
 * Anything with an `update(elapsed, delta)` method can be added via `add()`,
 * and anything with `resize(sizes)` gets called when the window changes size.
 *
 * The loop runs on gsap.ticker so Three.js, GSAP and Lenis all share one
 * requestAnimationFrame — scroll and 3D never drift out of sync.
 */
export class Experience {
  constructor(canvas) {
    this.canvas = canvas
    this.sizes = { width: 0, height: 0, pixelRatio: 1 }

    // No scene background: the canvas is transparent and the page behind it
    // is pure black — so HTML can sit BEHIND the particles (the loading screen's
    // ghost digits) while looking exactly the same everywhere else.
    this.scene = new THREE.Scene()

    const c = config.camera
    this.camera = new THREE.PerspectiveCamera(c.fov, 1, c.near, c.far)
    this.camera.position.fromArray(c.position)
    this.scene.add(this.camera)

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: config.renderer.antialias,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0x000000, 0)

    // THREE.Clock is deprecated since r183 — Timer is its replacement.
    // We clamp each frame's delta ourselves (see tick), so coming back to a
    // background tab never causes a jump — no Page Visibility hookup needed.
    this.timer = new THREE.Timer()

    // Plain arrays (not Sets) so the per-frame loop allocates nothing.
    this._updatables = []
    this._resizables = []
    this.elapsed = 0
    this.delta = 0
    this._pixelRatioCap = config.renderer.maxPixelRatio
    this._sampleTime = 0
    this._sampleFrames = 0

    this._onResize = this.resize.bind(this)
    window.addEventListener('resize', this._onResize)
    this.resize()

    this._tick = this.tick.bind(this)
    gsap.ticker.add(this._tick)
  }

  /** Register something to be updated every frame / resized. */
  add(thing) {
    if (typeof thing.update === 'function') this._updatables.push(thing)
    if (typeof thing.resize === 'function') {
      this._resizables.push(thing)
      thing.resize(this.sizes)
    }
    return thing
  }

  remove(thing) {
    const u = this._updatables.indexOf(thing)
    if (u !== -1) this._updatables.splice(u, 1)
    const r = this._resizables.indexOf(thing)
    if (r !== -1) this._resizables.splice(r, 1)
  }

  resize() {
    const s = this.sizes
    // Measure the canvas' real CSS box (see canvas.webgl in base.css), so the
    // drawing buffer, camera aspect and layouts all match what's displayed.
    const width = this.canvas.clientWidth || window.innerWidth
    const height = this.canvas.clientHeight || window.innerHeight
    const pixelRatio = Math.min(window.devicePixelRatio || 1, this._pixelRatioCap)
    // Mobile toolbars fire resize events without changing the canvas box.
    if (width === s.width && height === s.height && pixelRatio === s.pixelRatio) return
    s.width = width
    s.height = height
    s.pixelRatio = pixelRatio

    this.camera.aspect = s.width / s.height
    this.camera.updateProjectionMatrix()

    this.renderer.setPixelRatio(s.pixelRatio)
    this.renderer.setSize(s.width, s.height, false) // false: CSS controls canvas size

    for (let i = 0; i < this._resizables.length; i++) this._resizables[i].resize(s)
  }

  tick() {
    this.timer.update()
    // Clamp delta so a dropped frame (or a tab that was in the background)
    // never makes things jump; `elapsed` is the sum of clamped deltas.
    this.delta = Math.min(this.timer.getDelta(), 1 / 20)
    this.elapsed += this.delta

    for (let i = 0; i < this._updatables.length; i++) {
      this._updatables[i].update(this.elapsed, this.delta)
    }
    this.renderer.render(this.scene, this.camera)
    this._adaptQuality()
  }

  /**
   * Average the real frame time over ~2 seconds. If it's consistently slow,
   * render at a lower pixel ratio (fewer pixels = much cheaper).
   */
  _adaptQuality() {
    const a = config.renderer.adaptive
    if (!a || this.sizes.pixelRatio <= a.minPixelRatio) return
    const raw = this.timer.getDelta()
    if (raw > 0.25) return // tab was in the background — ignore
    this._sampleTime += raw
    this._sampleFrames++
    if (this._sampleTime < 2) return
    const avgMs = (this._sampleTime / this._sampleFrames) * 1000
    this._sampleTime = 0
    this._sampleFrames = 0
    // The threshold sits below 30 fps on purpose: displays/browsers that cap
    // the frame rate at 30 Hz (e.g. battery saver) must not be mistaken for
    // an overloaded GPU — dropping resolution wouldn't help them.
    if (avgMs > a.slowFrameMs) {
      this._pixelRatioCap = Math.max(a.minPixelRatio, this.sizes.pixelRatio - a.step)
      this.resize()
      console.info(`[perf] avg frame ${avgMs.toFixed(1)}ms → pixel ratio ${this._pixelRatioCap}`)
    }
  }

  /** Free GPU memory and listeners (used on hot-reload / teardown). */
  destroy() {
    gsap.ticker.remove(this._tick)
    window.removeEventListener('resize', this._onResize)
    for (let i = 0; i < this._updatables.length; i++) this._updatables[i].dispose?.()
    this._updatables.length = 0
    this._resizables.length = 0
    this.timer.dispose()
    this.renderer.dispose()
  }
}
