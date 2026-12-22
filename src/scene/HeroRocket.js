import * as THREE from 'three'
import { prefersReducedMotion } from '../config.js'
import { BLUES, rgb255 } from '../theme/blues.js'

const TEX = 512 // texture size (px); the craft and its light are drawn once, here

/**
 * The hero scene's rocket: a tiny craft with a star of light at its engine,
 * at the top end of the exhaust trail (the launch scene's dots only paint the
 * trail, the clouds and the sea).
 *
 * It's drawn as sprites, not dots, so it stays crisp. It rides the particle scene's
 * own placement: every frame it reads the matrix of the slot that shows the
 * hero shape and sits on the trail's last point (set up by
 * ParticleSystem.setFlow) — so it stays on the nozzle whatever the screen
 * size, the intro's growth or the mouse turn — and fades as the dust leaves
 * for the next shape.
 */
export class HeroRocket {
  /**
   * @param {object} o
   * @param {import('../particles/ParticleSystem.js').ParticleSystem} o.particles
   * @param {THREE.Camera} o.camera
   * @param {number} [o.shape]   index of the hero shape
   * @param {() => { size: number, minPx?: number }} o.look  the sprite's size in the shape's own units
   *   (the scene is 4 across) and the smallest it may be on screen — read every frame: it changes with the picture
   * @param {() => number} o.pxPerUnit  CSS px one of those units covers at full size
   */
  constructor({ particles, camera, shape = 0, look, pxPerUnit }) {
    this.particles = particles
    this.camera = camera
    this.shape = shape
    this.look = look
    this.pxPerUnit = pxPerUnit
    // Two sprites at the nozzle, both turned to the heading: the engine's
    // light (a flame trailing behind) and the craft.
    const sprite = (draw) => {
      const texture = new THREE.CanvasTexture(draw())
      texture.colorSpace = THREE.SRGBColorSpace
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }),
      )
      s.renderOrder = 10 // over the dots
      return s
    }
    this.star = sprite(drawStar)
    this.craft = sprite(drawCraft)
    this.object = new THREE.Group()
    this.object.add(this.star, this.craft)
    this.object.visible = false
  }

  update(elapsed) {
    const ps = this.particles
    const flow = ps.flowLocal
    const u = ps.uniforms
    const progress = u.uProgress.value
    // How much of the hero shape is on screen: all of it while its slot is
    // the one showing, fading over the first / last part of a morph.
    let presence = 0
    let matrix = null
    if (flow && flow.index === this.shape) {
      if (ps.slots.A.shape === this.shape) {
        // (gone by the time the trail has visibly come apart: a craft left
        // hanging where its exhaust used to be reads as misplaced)
        presence = (1 - THREE.MathUtils.smoothstep(progress, 0, 0.12)) * settled(u.uReplaceA.value)
        matrix = u.uMatrixA.value
      } else if (ps.slots.B.shape === this.shape) {
        presence = THREE.MathUtils.smoothstep(progress, 0.88, 1) * settled(u.uReplaceB.value)
        matrix = u.uMatrixB.value
      }
      presence *= 1 - Math.min(1, ps.state.scatter * 3) // not among the scattered stars
    }
    this.object.visible = presence > 0.001
    if (!this.object.visible) return

    // The nozzle (the trail's last point) and the heading, shape units → world
    const nozzle = flow.curve[3]
    const before = flow.curve[2]
    _a.set(nozzle.x, nozzle.y, flow.z).applyMatrix4(matrix).applyMatrix4(ps.points.matrixWorld)
    _b.set(nozzle.x + (nozzle.x - before.x) * 0.2, nozzle.y + (nozzle.y - before.y) * 0.2, flow.z)
      .applyMatrix4(matrix)
      .applyMatrix4(ps.points.matrixWorld)
    // The cursor's lens moves the craft exactly as it moves the dots round it
    // (same maths as the particle shader, §7b): pushed outward from the
    // cursor and lifted toward the viewer, most right under it — so the craft
    // parts with its exhaust instead of standing still while the dots scatter.
    let lens = 0
    if (u.uLensFade.value > 0.001) {
      const cam = this.camera.position
      _ray.copy(u.uMouse.value).sub(cam).normalize()
      _fwd.set(0, 0, -1).transformDirection(this.camera.matrixWorld)
      _from.copy(_a).sub(cam)
      _away.copy(_from).addScaledVector(_ray, -_from.dot(_fwd) / _ray.dot(_fwd))
      const radius = u.uLensRadius.value
      lens = (1 - THREE.MathUtils.smoothstep(_away.length(), 0, radius)) * u.uLensFade.value
      if (lens > 0) {
        _dir.copy(_away).addScaledVector(_ray, -Math.max(u.uLensLift.value, 1e-3) * radius).normalize()
        const push = _dir.multiplyScalar(lens * u.uLensPush.value * radius)
        _a.add(push)
        _b.add(push)
      }
    }
    this.object.position.copy(_a)

    // Size follows the scene's own scale (a matrix column's length = the layout's scale)
    const { size, minPx = 0 } = this.look()
    const box = Math.max(size, minPx / Math.max(this.pxPerUnit(), 1e-3))
    const scale = _c.setFromMatrixColumn(matrix, 0).length() * box * (1 + 0.35 * lens) // (a little bigger under the lens, like the dots)
    // A slow, slight flicker of the light (still under reduced motion)
    const flicker = prefersReducedMotion ? 1 : 0.94 + 0.06 * Math.sin(elapsed * 5.1) * Math.sin(elapsed * 1.7 + 1)
    this.star.scale.set(scale * flicker, scale * flicker, 1)
    this.star.material.opacity = presence * (prefersReducedMotion ? 1 : 0.9 + 0.1 * flicker)
    this.craft.scale.set(scale, scale, 1)
    this.craft.material.opacity = presence

    // Turn the craft — and its flame, which trails behind it — to the heading as seen on screen
    _a.project(this.camera)
    _b.project(this.camera)
    this.craft.material.rotation = Math.atan2(_b.y - _a.y, (_b.x - _a.x) * this.camera.aspect)
    this.star.material.rotation = this.craft.material.rotation
  }

  dispose() {
    for (const s of [this.star, this.craft]) {
      s.material.map.dispose()
      s.material.dispose()
    }
  }
}

/** 0 → 1 as the dots arrive on a new picture's trail (ParticleSystem._replace; 1 = there). */
const settled = (replace) => THREE.MathUtils.smoothstep(replace, 0.7, 1)

const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _ray = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _from = new THREE.Vector3()
const _away = new THREE.Vector3()
const _dir = new THREE.Vector3()

/** A square canvas with its origin at the centre. */
function canvas() {
  const c = document.createElement('canvas')
  c.width = c.height = TEX
  const g = c.getContext('2d')
  g.translate(TEX / 2, TEX / 2)
  return [c, g]
}

/**
 * The engine's light, in the craft's own frame (it heads toward +x, the
 * nozzle is at the centre): a small hot core at the nozzle and a flame
 * trailing BEHIND it, down the exhaust — white fading to the page's blue. Nothing
 * shines ahead of the craft or out to the sides.
 */
function drawStar() {
  const [c, g] = canvas()
  const m = TEX / 2
  // a soft warm glow, sitting a little behind the nozzle
  g.save()
  g.translate(-m * 0.05, 0)
  const halo = g.createRadialGradient(0, 0, 0, 0, 0, m * 0.2)
  // (the site's blue scale: src/theme/blues.js)
  halo.addColorStop(0, `rgba(${rgb255(BLUES.white)},0.5)`)
  halo.addColorStop(0.35, `rgba(${rgb255(BLUES.light)},0.14)`)
  halo.addColorStop(1, `rgba(${rgb255(BLUES.main)},0)`)
  g.fillStyle = halo
  g.fillRect(-m, -m, TEX, TEX)
  g.restore()
  // the flame: a long teardrop from the nozzle back along the trail
  const flame = (length, width, alpha, rgb) => {
    g.save()
    g.translate(-length * 0.42, 0)
    g.scale(1, width / length)
    const f = g.createRadialGradient(length * 0.42, 0, 0, 0, 0, length)
    f.addColorStop(0, `rgba(255,255,255,${alpha})`)
    f.addColorStop(0.3, `rgba(${rgb},${alpha * 0.6})`)
    f.addColorStop(1, `rgba(${rgb},0)`)
    g.fillStyle = f
    g.beginPath()
    g.arc(0, 0, length, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }
  flame(m * 0.6, m * 0.06, 0.7, rgb255(BLUES.light))
  flame(m * 0.2, m * 0.034, 0.95, rgb255(BLUES.pale))
  // the hot core, right at the nozzle
  const core = g.createRadialGradient(-2, 0, 0, -2, 0, m * 0.045)
  core.addColorStop(0, 'rgba(255,255,255,1)')
  core.addColorStop(0.5, `rgba(${rgb255(BLUES.white)},0.7)`)
  core.addColorStop(1, `rgba(${rgb255(BLUES.light)},0)`)
  g.fillStyle = core
  g.fillRect(-m, -m, TEX, TEX)
  return c
}

/**
 * The craft, heading toward +x from the centre (its nozzle): a slender
 * white rocket — engine bell, body with a soft shaded underside, a long
 * tapering nose and two swept fins.
 */
function drawCraft() {
  const [c, g] = canvas()
  // body + nose
  const body = g.createLinearGradient(0, -5, 0, 5)
  body.addColorStop(0, 'rgba(255,255,255,1)')
  body.addColorStop(0.55, 'rgba(236,240,248,1)')
  body.addColorStop(1, 'rgba(150,162,184,1)')
  g.fillStyle = body
  g.beginPath()
  g.moveTo(4, -4)
  g.lineTo(78, -4)
  g.quadraticCurveTo(112, -3.2, 140, 0)
  g.quadraticCurveTo(112, 3.2, 78, 4)
  g.lineTo(4, 4)
  g.closePath()
  g.fill()
  // engine bell
  g.fillStyle = 'rgba(190,198,214,1)'
  g.beginPath()
  g.moveTo(4, -3)
  g.lineTo(-5, -5)
  g.lineTo(-5, 5)
  g.lineTo(4, 3)
  g.closePath()
  g.fill()
  // fins, swept back
  g.fillStyle = 'rgba(226,232,244,1)'
  for (const s of [-1, 1]) {
    g.beginPath()
    g.moveTo(26, 3.6 * s)
    g.lineTo(2, 13 * s)
    g.lineTo(-4, 13 * s)
    g.lineTo(4, 3.6 * s)
    g.closePath()
    g.fill()
  }
  return c
}
