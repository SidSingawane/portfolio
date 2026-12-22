import * as THREE from 'three'
import { config, prefersReducedMotion } from '../config.js'
import { WAKE_STAMPS } from '../particles/ParticleSystem.js'

/**
 * Cursor wake, merged with an optional `config.wake` block. While the mouse
 * moves FAST, a short trail of stamps parts the dots behind it, and the gap
 * heals within a second. Sizes are shares of the lens radius, so the wake
 * scales with the lens. Desktop only (the lens is off on touch) and off
 * under reduced motion, like the lens push.
 */
export const WAKE_DEFAULTS = {
  enabled: true,
  minSpeed: 1200, // CSS px per second: a slower cursor leaves no wake at all…
  fullSpeed: 2800, // …and from this speed on a stamp has its full strength
  radius: 0.45, // each stamp's reach, × the lens radius
  push: 0.09, // how far the dots at a stamp part, × the lens radius (keep ≤ 0.1 so it never competes with the lens)
  lift: 0.3, // near a stamp's centre the push turns toward you (like the lens's lift)
  heal: 0.9, // seconds for the gap to close again
}

// Scratch objects — update() allocates nothing.
const _ndc = new THREE.Vector2()
const _normal = new THREE.Vector3()
const _focus = new THREE.Vector3()
const _hit = new THREE.Vector3()
const _toCam = new THREE.Vector3()

/**
 * The cursor lens: turns the 2D mouse into a 3D point, and the particles
 * around it swell toward you and grow — like a magnifying glass.
 *
 *   last mouse position (pixels) → normalised device coords (-1..1)
 *   → THREE.Raycaster ray from the camera through that point
 *   → where the ray hits an invisible camera-facing plane through the
 *     CURRENT model's centre (recomputed every frame, so the lens stays
 *     under the cursor while you scroll with a still mouse)
 *   → eased into the shader's uMouse uniform (world space, same as particles)
 *
 * The radius is a share of the screen height (config.lens.radius),
 * converted to world units at the model's depth each frame, so the lens
 * always covers the same part of the screen.
 *
 * A fast-moving cursor also leaves a short wake behind it (see
 * WAKE_DEFAULTS and _updateWake): the dots part along its path and close
 * up again within a second.
 *
 * Dev only: press "D" to show the lens centre + radius ring and live numbers.
 */
export class MouseLens {
  constructor({ camera, particles, choreography, scene }) {
    this.camera = camera
    this.particles = particles
    this.choreography = choreography
    this.scene = scene
    this.uniforms = particles.material.uniforms
    this.enabled = config.lens.enabled
    // Reduced motion: no push / grow under the cursor (the point is still
    // tracked, so the trailing disc keeps following it)
    this.pushes = this.enabled && !prefersReducedMotion
    this.active = false // switched on by enable() once the hero intro has finished

    this.raycaster = new THREE.Raycaster()
    this.plane = new THREE.Plane()
    this.target = new THREE.Vector3(0, 0, 0)
    this.pointer = { x: 0, y: 0, px: -1, py: -1, inside: false }
    this.size = { width: window.innerWidth, height: window.innerHeight }
    this.fade = 0 // 0..1 overall strength of the effect
    this.radiusWorld = 1
    this._placed = false // the first time the lens appears it starts right under the cursor

    // Cursor wake: stamps go round a small ring buffer (uWake). A new one is
    // dropped at most every `_stampEvery` seconds, so the slot it overwrites
    // is always over half healed — an old stamp never vanishes mid-gap.
    this.wake = { ...WAKE_DEFAULTS, ...config.wake }
    this.uniforms.uWakeShape.value.set(this.wake.radius, this.wake.push, this.wake.lift, this.wake.heal)
    this._stampEvery = (this.wake.heal * 0.55) / WAKE_STAMPS
    this._lastStamp = -Infinity
    this._nextStamp = 0
    this._speed = 0 // eased pointer speed, CSS px per second
    this._last = { x: -1, y: -1 } // pointer position at the previous frame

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

    if (import.meta.env.DEV) {
      this._onKey = (e) => {
        if ((e.key === 'd' || e.key === 'D') && !e.metaKey && !e.ctrlKey && !e.target.closest?.('input, textarea')) {
          this._toggleDebug()
        }
      }
      window.addEventListener('keydown', this._onKey)
    }
  }

  /** Start the lens (called after the loading screen + hero intro). */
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

    // 1. Pixels → normalised device coordinates (-1 … 1, y up), from the
    //    LAST known mouse position — so it updates while scrolling too.
    if (p.px >= 0) {
      p.x = (p.px / this.size.width) * 2 - 1
      p.y = -((p.py / this.size.height) * 2 - 1)
    }
    // Feed the camera parallax with the same pointer (off for reduced motion)
    const parallax = this.active && p.inside && !prefersReducedMotion
    this.choreography.pointer.x = parallax ? p.x : 0
    this.choreography.pointer.y = parallax ? p.y : 0

    // 2. Camera-facing plane through the model the viewer is looking at
    const focus = this.particles.getFocusLayout()
    this.camera.getWorldDirection(_normal).negate()
    _focus.set(focus.x, focus.y, focus.z)
    this.plane.setFromNormalAndCoplanarPoint(_normal, _focus)

    // 3. Ray from the camera through the mouse → hit point on that plane
    _ndc.set(p.x, p.y)
    this.raycaster.setFromCamera(_ndc, this.camera)
    if (this.raycaster.ray.intersectPlane(this.plane, _hit)) this.target.copy(_hit)

    // 5. On/off fade: on while active, the mouse is in the window and the
    //    particles are in the scroll sections (also during transitions —
    //    the lens works on the dust too, like the reference).
    const wanted = this.pushes && this.active && p.inside && this.particles.mode === 'scroll' ? 1 : 0
    // Smooth fade (≈95% done after fadeTime seconds), never a snap
    this.fade += (wanted - this.fade) * (1 - Math.exp(-delta / (l.fadeTime / 3)))

    // 5b. The lens follows the cursor lazily (frame-rate independent). The
    //    very first time it appears it starts right under the cursor.
    if (!this._placed && wanted) {
      u.uMouse.value.copy(this.target)
      this._placed = true
    }
    u.uMouse.value.lerp(this.target, 1 - Math.exp(-l.followSpeed * delta))

    // 4. Radius: share of the screen height → world units at the lens's
    //    DEPTH (distance along the view direction, not straight-line). The
    //    visible height there is 2 × depth × tan(fov / 2). Taken from the
    //    eased lens point, so it glides smoothly when the focus switches
    //    from one model to the next mid-transition (no size jump).
    this._depth = Math.max(_toCam.subVectors(this.camera.position, u.uMouse.value).dot(_normal), 0.1)
    this.radiusWorld = l.radius * 2 * this._depth * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    u.uLensRadius.value = this.radiusWorld
    u.uLensFade.value = this.fade

    this._updateWake(elapsed, delta, wanted)

    if (this._debug) this._updateDebug()
  }

  /**
   * 6. Cursor wake: while the pointer moves fast, drop a stamp every
   *    `_stampEvery` seconds — the stretch of path from the previous stamp
   *    to the point under the cursor now, with both times. The shader parts
   *    the dots along it and lets the gap heal. A slow or still cursor drops
   *    nothing, so the wake simply fades out.
   */
  _updateWake(elapsed, delta, wanted) {
    const p = this.pointer
    const w = this.wake
    const u = this.uniforms

    // Pointer speed from how far it moved since the last frame, eased over
    // ~50 ms (pointer events and frames don't line up one to one). Coming
    // back into the window is a jump, not a fast stroke: start afresh.
    const tracked = p.inside && p.px >= 0
    const moved = tracked && this._last.x >= 0 ? Math.hypot(p.px - this._last.x, p.py - this._last.y) : 0
    this._last.x = tracked ? p.px : -1
    this._last.y = p.py
    if (delta > 0) this._speed += (moved / delta - this._speed) * (1 - Math.exp(-delta / 0.05))

    if (w.enabled && wanted && this._speed > w.minSpeed && elapsed - this._lastStamp >= this._stampEvery) {
      const i = this._nextStamp
      const prev = (i + WAKE_STAMPS - 1) % WAKE_STAMPS // the stamp dropped last
      const to = u.uWake.value
      const from = u.uWakeFrom.value
      // Still the same stroke? Then this stamp covers the path since the
      // last one (a continuous channel); a new stroke starts with a point.
      const joined = elapsed - this._lastStamp < this._stampEvery * 2.5
      if (joined) {
        for (let c = 0; c < 4; c++) from[i * 4 + c] = to[prev * 4 + c]
      } else {
        from[i * 4] = this.target.x
        from[i * 4 + 1] = this.target.y
        from[i * 4 + 2] = this.target.z
        from[i * 4 + 3] = elapsed
      }
      to[i * 4] = this.target.x
      to[i * 4 + 1] = this.target.y
      to[i * 4 + 2] = this.target.z
      to[i * 4 + 3] = elapsed
      u.uWakeAmp.value[i] = THREE.MathUtils.smoothstep(this._speed, w.minSpeed, w.fullSpeed)
      this._nextStamp = (i + 1) % WAKE_STAMPS
      this._lastStamp = elapsed
    }

    // Anything still healing? (otherwise the shader skips the whole block)
    let on = 0
    for (let i = 0; i < WAKE_STAMPS; i++) {
      if (u.uWakeAmp.value[i] <= 0) continue
      if (elapsed - u.uWake.value[i * 4 + 3] < w.heal) on = 1
      else u.uWakeAmp.value[i] = 0
    }
    u.uWakeOn.value = on
  }

  // ── Dev-only debug view ("D") ──────────────────────────────────
  _toggleDebug() {
    if (this._debug) {
      this._debug.hud.remove()
      this.scene.remove(this._debug.group)
      this._debug.group.traverse((o) => {
        o.geometry?.dispose()
        o.material?.dispose()
      })
      this._debug = null
      console.info('[lens] debug off')
      return
    }
    const group = new THREE.Group()
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0xff3366, depthTest: false }),
    )
    const ringPts = []
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2
      ringPts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0))
    }
    const ring = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(ringPts),
      new THREE.LineBasicMaterial({ color: 0x33ffcc, depthTest: false }),
    )
    dot.renderOrder = ring.renderOrder = 10
    group.add(dot, ring)
    this.scene.add(group)
    // live numbers, top-right
    const hud = document.createElement('pre')
    Object.assign(hud.style, {
      position: 'fixed', right: '8px', top: '80px', zIndex: 200, margin: 0, padding: '8px 10px',
      font: '11px/1.45 ui-monospace, monospace', color: '#9fd0ff', background: 'rgba(0,0,0,0.75)',
      border: '1px solid #234', pointerEvents: 'none',
    })
    document.body.appendChild(hud)
    this._debug = { group, dot, ring, hud, frame: 0 }
    this._updateDebug()
    console.info('[lens] debug on', this.debugReport())
  }

  _updateDebug() {
    const d = this._debug
    d.group.position.copy(this.uniforms.uMouse.value)
    d.group.quaternion.copy(this.camera.quaternion) // ring faces the camera
    d.dot.scale.setScalar(this.radiusWorld * 0.03)
    d.ring.scale.setScalar(this.radiusWorld)
    if (d.frame++ % 6) return // refresh the text ~10× a second
    const rep = this.debugReport()
    d.hud.textContent =
      `LENS debug (press D to hide)\n` +
      `fade      ${rep.fade}   mode ${this.particles.mode}   morph ${this.choreography.morph.toFixed(3)}\n` +
      `radius    ${rep.radiusPx}px (${rep.radiusShare} of screen height) = ${rep.radiusWorld} world\n` +
      `push      ${rep.pushAtCentreWorld} world at the centre · dots +${rep.sizeBoostCss} CSS px\n` +
      `lens at   ${rep.lensOnScreen.x},${rep.lensOnScreen.y}  cursor ${rep.cursorAt.x},${rep.cursorAt.y}\n` +
      `wake      ${rep.wake.speed} px/s (stamps above ${this.wake.minSpeed}) · ${rep.wake.healing ? 'healing' : 'off'}`
  }

  /** Numbers for the debug view / tests. */
  debugReport() {
    const l = config.lens
    const screen = (v) => {
      const s = v.clone().project(this.camera)
      return { x: Math.round(((s.x + 1) / 2) * this.size.width), y: Math.round(((1 - s.y) / 2) * this.size.height) }
    }
    return {
      space: 'world (camera-facing plane through the current model centre)',
      radiusShare: l.radius,
      // measured back from the world radius, so it shows what's really drawn
      radiusPx: Math.round((this.radiusWorld / (2 * (this._depth ?? 1) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)))) * this.size.height),
      radiusWorld: +this.radiusWorld.toFixed(3),
      pushAtCentreWorld: +(this.radiusWorld * l.push).toFixed(3),
      sizeBoostCss: l.sizeBoost,
      fade: +this.fade.toFixed(2),
      lensOnScreen: screen(this.uniforms.uMouse.value),
      cursorAt: { x: Math.round(this.pointer.px), y: Math.round(this.pointer.py) },
      wake: { speed: Math.round(this._speed), healing: this.uniforms.uWakeOn.value > 0 },
    }
  }

  dispose() {
    if (!this.enabled) return
    window.removeEventListener('pointermove', this._onMove)
    document.documentElement.removeEventListener('pointerleave', this._onLeave)
    if (this._onKey) window.removeEventListener('keydown', this._onKey)
    if (this._debug) this._toggleDebug()
  }
}
