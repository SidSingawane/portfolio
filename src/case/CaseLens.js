import * as THREE from 'three'
import { config, prefersReducedMotion } from '../config.js'
import { caseConfig } from './settings.js'

// Scratch objects — update() allocates nothing.
const _ndc = new THREE.Vector2()
const _normal = new THREE.Vector3()
const _hit = new THREE.Vector3()
const _toCam = new THREE.Vector3()

/**
 * The case-study pages' cursor lens + camera swing — the home page's
 * MouseLens and Choreography camera swing in one small driver, without the
 * models (those two are wired to the particle system and the scroll
 * choreography, which these pages don't have).
 *
 *   last mouse position (pixels) → normalised device coords (-1..1)
 *   → camera swing: the camera slides toward the mouse but keeps looking at
 *     the dust cloud's centre, so the whole cloud TURNS with the mouse
 *     (config.camera.swing, exactly like the home page)
 *   → a ray from that camera through the mouse hits an invisible
 *     camera-facing plane through the cloud's centre
 *   → eased into uMouse, which the ambient shader reads (world space)
 *
 * It owns the lens uniforms (`uniforms`) — hand them to the dust with
 * `ambient.shareLens(lens.uniforms)`. It also exposes what CursorDisc reads
 * from a lens: `enabled`, `active`, `pointer.inside` and `target`.
 *
 * Touch: off entirely (no mouse). Reduced motion: no swing and no push —
 * the point under the cursor is still tracked, for the trailing disc.
 */
export class CaseLens {
  constructor({ camera, focus = config.ambient.center }) {
    this.camera = camera
    this.focus = new THREE.Vector3().fromArray(focus)
    // Tracking the mouse at all (CursorDisc reads this): never on touch.
    this.enabled = config.lens.enabled
    // The visible effects: pushing the dust, and turning the scene.
    this.pushes = this.enabled && !prefersReducedMotion && caseConfig.lens.push > 0
    this.swings = this.enabled && !prefersReducedMotion && caseConfig.swing.scale > 0
    this.active = false // switched on by enable() once the loading screen has left

    this.raycaster = new THREE.Raycaster()
    this.plane = new THREE.Plane()
    this.target = new THREE.Vector3().copy(this.focus)
    this.pointer = { x: 0, y: 0, px: -1, py: -1, inside: false }
    this.size = { width: window.innerWidth, height: window.innerHeight }
    this.fade = 0 // 0..1 overall strength of the lens
    this.radiusWorld = 1
    this._placed = false // the first time the lens appears it starts right under the cursor

    // The same uniforms the model particles carry (see Ambient.shareLens).
    const l = config.lens
    this.uniforms = {
      uMouse: { value: new THREE.Vector3(0, 0, -1) },
      uLensRadius: { value: 1 }, // world units, recomputed from the screen height every frame
      uLensPush: { value: l.push * caseConfig.lens.push },
      uLensLift: { value: l.lift },
      uLensSize: { value: l.sizeBoost },
      uLensFade: { value: 0 }, // 0 = off until enable()
    }

    // Camera swing state (same maths as Choreography step 3b). The camera
    // rests where config.camera puts it; these pages never move it otherwise.
    this._rest = camera.position.clone()
    this._swing = new THREE.Vector3()
    this._swingTarget = new THREE.Vector3()
    this._lookAt = new THREE.Vector3()
    this._look = Math.max(this._rest.z - this.focus.z, 1) // distance to the cloud's depth
    this._aim() // look at the cloud's centre from the start

    if (!this.enabled) return
    this._onMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return
      this.pointer.px = e.clientX
      this.pointer.py = e.clientY
      this.pointer.inside = true
    }
    this._onLeave = () => (this.pointer.inside = false)
    window.addEventListener('pointermove', this._onMove, { passive: true })
    document.documentElement.addEventListener('pointerleave', this._onLeave)
  }

  /** Start the lens + swing (called when the loading screen leaves). */
  enable() {
    this.active = this.enabled
  }

  resize(sizes) {
    this.size.width = sizes.width
    this.size.height = sizes.height
  }

  update(elapsed, delta) {
    if (!this.enabled) return
    const p = this.pointer
    const l = config.lens
    const u = this.uniforms

    // 1. Pixels → normalised device coordinates (-1 … 1, y up)
    if (p.px >= 0) {
      p.x = (p.px / this.size.width) * 2 - 1
      p.y = -((p.py / this.size.height) * 2 - 1)
    }

    // 2. Camera swing: slide toward the mouse, keep looking at the cloud's
    //    centre → the dust turns by up to swing.angle at the screen edge.
    //    Eases back to rest when the mouse leaves the window.
    const sw = config.camera.swing
    const on = this.swings && this.active && p.inside
    const reach = Math.tan(THREE.MathUtils.degToRad(sw.angle * caseConfig.swing.scale)) * this._look
    this._swingTarget.set(on ? p.x * reach : 0, on ? p.y * reach * sw.vertical : 0, 0)
    this._swing.lerp(this._swingTarget, 1 - Math.exp(-delta * sw.speed))
    this._aim()

    // 3. Camera-facing plane through the cloud's centre; ray from the
    //    (swung) camera through the mouse → the point under the cursor.
    this.camera.getWorldDirection(_normal).negate()
    this.plane.setFromNormalAndCoplanarPoint(_normal, this.focus)
    _ndc.set(p.x, p.y)
    this.raycaster.setFromCamera(_ndc, this.camera)
    if (this.raycaster.ray.intersectPlane(this.plane, _hit)) this.target.copy(_hit)

    // 4. On/off fade (≈95% done after fadeTime seconds), never a snap
    const wanted = this.pushes && this.active && p.inside ? 1 : 0
    this.fade += (wanted - this.fade) * (1 - Math.exp(-delta / (l.fadeTime / 3)))

    // 5. The lens follows the cursor lazily (frame-rate independent); the
    //    very first time it appears it starts right under the cursor.
    if (!this._placed && this.active && p.inside) {
      u.uMouse.value.copy(this.target)
      this._placed = true
    }
    u.uMouse.value.lerp(this.target, 1 - Math.exp(-l.followSpeed * delta))

    // 6. Radius: a share of the screen height → world units at the lens's
    //    depth (visible height there = 2 × depth × tan(fov / 2)).
    const depth = Math.max(_toCam.subVectors(this.camera.position, u.uMouse.value).dot(_normal), 0.1)
    this.radiusWorld = l.radius * 2 * depth * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    u.uLensRadius.value = this.radiusWorld
    u.uLensFade.value = this.fade
  }

  /** Place the camera at rest + swing, looking at the cloud's depth straight ahead. */
  _aim() {
    this.camera.position.copy(this._rest).add(this._swing)
    this._lookAt.set(this._rest.x, this._rest.y, this._rest.z - this._look)
    this.camera.lookAt(this._lookAt)
    // the raycast below (and CursorDisc) use this frame's camera
    this.camera.updateMatrixWorld()
  }

  dispose() {
    if (!this.enabled) return
    window.removeEventListener('pointermove', this._onMove)
    document.documentElement.removeEventListener('pointerleave', this._onLeave)
  }
}
