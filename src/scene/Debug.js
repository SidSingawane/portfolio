import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

/**
 * Dev helpers, only loaded with ?debug in the URL.
 *   ?debug        → FPS / frame-time / particle-count meter (top-left)
 *   ?debug=orbit  → also OrbitControls: drag to orbit, wheel to zoom.
 *                   (Scroll choreography stops moving the camera while on.)
 */
export class Debug {
  constructor({ experience, particles, choreography, mode }) {
    this.experience = experience
    this.frames = 0
    this.acc = 0

    this.el = document.createElement('div')
    Object.assign(this.el.style, {
      position: 'fixed',
      left: '8px',
      bottom: '8px',
      zIndex: 200,
      padding: '6px 10px',
      font: '11px/1.4 ui-monospace, monospace',
      color: '#9f9',
      background: 'rgba(0,0,0,0.7)',
      border: '1px solid #333',
      pointerEvents: 'none',
      whiteSpace: 'pre',
    })
    document.body.appendChild(this.el)
    this.particles = particles

    if (mode === 'orbit') {
      choreography.cameraEnabled = false
      const canvas = experience.renderer.domElement
      canvas.style.pointerEvents = 'auto'
      canvas.style.zIndex = 60
      this.controls = new OrbitControls(experience.camera, canvas)
      this.controls.enableDamping = true
    }
  }

  update(elapsed, delta) {
    this.controls?.update()
    this.frames++
    this.acc += delta
    if (this.acc >= 0.5) {
      const fps = this.frames / this.acc
      const r = this.experience.renderer
      this.el.textContent =
        `${fps.toFixed(0)} fps  ${((this.acc / this.frames) * 1000).toFixed(1)} ms\n` +
        `particles ${this.particles.count} · stars ${r.info.render.points - this.particles.count}\n` +
        `pixel ratio ${r.getPixelRatio()} · draw calls ${r.info.render.calls}\n` +
        `morph ${this.particles.state.morph.toFixed(2)} · scatter ${this.particles.state.scatter.toFixed(2)}`
      this.frames = 0
      this.acc = 0
    }
  }

  dispose() {
    this.controls?.dispose()
    this.el.remove()
  }
}
