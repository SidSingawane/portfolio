import gsap from 'gsap'
import { config, prefersReducedMotion } from '../config.js'
import { Experience } from '../scene/Experience.js'
import { DotGrid } from '../scene/DotGrid.js'
import { AmbientParticles } from '../particles/Ambient.js'
import { CursorDisc } from '../cursor/CursorDisc.js'
import { CaseLens } from './CaseLens.js'
import { ScrollTurn } from './ScrollTurn.js'
import { caseConfig } from './settings.js'

/**
 * The case-study pages' light particle scene: the same full-screen canvas
 * as the home page, behind the page content, with only
 *
 *   • the fine flickering dot grid        (bottom layer)
 *   • the loose ambient dust               (turns as the page scrolls)
 *   • the cursor lens on that dust + the camera's mouse swing
 *   • the faint disc trailing the cursor dot
 *
 * No particle models, no morphing. Everything starts invisible (it would
 * only be drawn under the loading screen) and fades in with show().
 *
 * Throws if WebGL can't start — the caller then keeps the page without it.
 */
export class CaseScene {
  /**
   * @param {object} o
   * @param {HTMLCanvasElement} o.canvas  canvas.webgl (fixed, full screen)
   * @param {import('../cursor/Cursor.js').Cursor} o.cursor  the DOM cursor dot (the disc hides while it hovers a link)
   * @param {import('../scroll/SmoothScroll.js').SmoothScroll} o.scroll  for the scroll-linked turn of the dust
   */
  constructor({ canvas, cursor, scroll }) {
    try {
      this._build({ canvas, cursor, scroll })
    } catch (err) {
      this.experience?.destroy() // free whatever started before the failure
      this.experience = null
      throw err
    }
  }

  _build({ canvas, cursor, scroll }) {
    this.experience = new Experience(canvas)
    const { camera, scene } = this.experience

    // Bottom layer: the fine dot grid (hidden until show())
    this.dotGrid = this.experience.add(new DotGrid())
    scene.add(this.dotGrid.mesh)
    // Case studies sit at "Featured work" depth: a faint teal light from the top
    this.dotGrid.setDepth(0.2, true)

    // Loose dots floating around the scene — invisible until show()
    this.ambient = this.experience.add(new AmbientParticles())
    this.ambient.material.uniforms.uAlpha.value = 0
    this.ambient.points.visible = false
    scene.add(this.ambient.points)

    // Order matters (same as the home page): first the camera (scroll turn
    // + mouse swing inside the lens), then the lens raycasts with this
    // frame's camera, then the disc follows the lens point.
    this.scrollTurn = this.experience.add(new ScrollTurn({ ambient: this.ambient, scroll }))
    this.lens = this.experience.add(new CaseLens({ camera, focus: config.ambient.center }))
    this.ambient.shareLens(this.lens.uniforms) // the dust reads this lens's values
    this.cursorDisc = this.experience.add(new CursorDisc({ lens: this.lens, cursor }))
  }

  /**
   * Fade the grid + dust in and switch the lens on (called when the loading
   * screen starts leaving, or straight away when it was skipped).
   */
  show() {
    if (this._shown) return
    this._shown = true
    const a = caseConfig.ambient
    const calm = prefersReducedMotion ? 0.5 : 1 // reduced motion: a shorter, plain fade
    this.dotGrid.show(caseConfig.dotGrid.fadeIn * calm)
    this.ambient.points.visible = true
    this._fade = gsap.to(this.ambient.material.uniforms.uAlpha, {
      value: a.alpha,
      duration: a.fadeIn * calm,
      delay: a.delay,
      ease: 'power1.inOut',
    })
    this.lens.enable()
  }

  destroy() {
    this._fade?.kill()
    // disposes every registered part (grid, dust, lens, scroll turn, disc)
    // plus the renderer itself
    this.experience?.destroy()
    this.experience = null
  }
}
