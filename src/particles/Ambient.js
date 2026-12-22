import * as THREE from 'three'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import vertexShader from '../shaders/ambient.vert.glsl'
import fragmentShader from '../shaders/ambient.frag.glsl'
import { config } from '../config.js'
import { fillPaletteColors } from './palette.js'
import { lookUniforms, makeLook, lookArray, packLook } from './dotLook.js'

/**
 * The ambient particles: loose dots floating all around the scene, not part
 * of any model (like the reference). Clearly visible, crisp, in the palette
 * colours; each one wobbles on its own little loop, the whole cloud slowly
 * turns as you scroll, and the cursor lens pushes them like the models.
 *
 *   • most dots fill a sphere around the models (config.ambient.radius), so
 *     they float in front of, around and behind them;
 *   • a share sits in a far shell — tiny specks that give the space depth.
 */
export class AmbientParticles {
  constructor() {
    const a = config.ambient
    const count = a.count
    const positions = new Float32Array(count * 3)
    const sizes = new Float32Array(count)
    const randoms = new Float32Array(count)
    const colors = new Float32Array(count * 3)
    const dir = new THREE.Vector3()

    for (let i = 0; i < count; i++) {
      // A random direction × a random distance from the cloud's centre
      dir.randomDirection()
      const far = Math.random() < a.farShare
      // Near cloud: evenly through the sphere (cube root = even density).
      // Far shell: between farRadius[0] and farRadius[1].
      const r = far
        ? THREE.MathUtils.lerp(a.farRadius[0], a.farRadius[1], Math.random())
        : a.radius * Math.cbrt(Math.random())
      dir.multiplyScalar(r).toArray(positions, i * 3)
      // Most dots in sizeRange, a few bigger ones
      sizes[i] = Math.random() < a.bigShare
        ? THREE.MathUtils.lerp(a.bigRange[0], a.bigRange[1], Math.random())
        : THREE.MathUtils.lerp(a.sizeRange[0], a.sizeRange[1], Math.random())
      randoms[i] = Math.random()
    }
    fillPaletteColors(colors, count)

    this.geometry = new THREE.BufferGeometry()
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    this.geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 1))
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))

    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uSize: { value: a.size },
        uMaxSize: { value: a.maxSize },
        uMinSize: { value: a.minSize },
        uRefDepth: { value: a.refDepth },
        uAlpha: { value: a.alpha },
        uWobble: { value: a.wobble },
        uTwinkle: { value: a.twinkle },
        uFog: { value: new THREE.Vector2(...a.fog) },
        uNearFade: { value: a.nearFade },
        uEdge: { value: config.particles.edge },
        // The loading sphere's look (config.dotLook → src/shaders/dotLook.glsl)
        ...lookUniforms(),
        uLook: { value: packLook(makeLook(a.look), lookArray()) }, // their own look values (LOOK_VALUES + ambient.look)
        uLookRadius: { value: a.radius * 0.6 }, // colours reach full blue / orange a little inside the cloud
        // Lens: replaced by the models' own uniform objects in shareLens(),
        // so the one MouseLens drives both. Off until then.
        uMouse: { value: new THREE.Vector3(0, 0, -1) },
        uLensRadius: { value: 1 },
        uLensPush: { value: 0 },
        uLensLift: { value: 0.25 },
        uLensSize: { value: 0 },
        uLensFade: { value: 0 },
      },
    })

    this.points = new THREE.Points(this.geometry, this.material)
    this.points.position.fromArray(a.center)
    // Positions move in the shader (wobble, lens) — skip CPU culling.
    this.points.frustumCulled = false
    this.points.renderOrder = 0 // after the dot grid (-1), before the models (1)

    // Page scroll length, measured only on resize / ScrollTrigger refresh
    // (reading it every frame would force the browser to re-layout).
    this._measure = () => (this._maxScroll = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1))
    this._measure()
    ScrollTrigger.addEventListener('refresh', this._measure)
  }

  /** Use the models' lens values (same objects → one lens for both). */
  shareLens(particleUniforms) {
    const u = this.material.uniforms
    for (const name of ['uMouse', 'uLensRadius', 'uLensPush', 'uLensLift', 'uLensSize', 'uLensFade']) {
      u[name] = particleUniforms[name]
    }
  }

  /** The cloud turns as the page scrolls (pixels → share of the page). */
  setScroll(pixels) {
    const turn = (pixels / this._maxScroll) * Math.PI * 2 * config.ambient.scrollTurns
    this.points.rotation.set(turn, turn, 0)
  }

  resize(sizes) {
    this.material.uniforms.uPixelRatio.value = sizes.pixelRatio
    this._measure()
  }

  update(elapsed) {
    this.material.uniforms.uTime.value = elapsed
  }

  dispose() {
    ScrollTrigger.removeEventListener('refresh', this._measure)
    this.geometry.dispose()
    this.material.dispose()
    this.points.removeFromParent()
  }
}
