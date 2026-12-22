import * as THREE from 'three'
import { BLUES } from '../theme/blues.js'

/**
 * WarpField: the loading screen's starfield (2026-11-23, after the user's
 * reference: stars streaming out of the centre at warp speed, then a calm
 * field of fine dots). Every star flies toward the camera; each is drawn as
 * a streak from where it was a moment ago to where it is now, so at speed
 * the stars stretch into lines radiating from the centre and, slowed down,
 * they shrink to round dots. In the site's colours: white, a light blue and
 * blue #2875C8.
 *
 *   setSpeed(s)      world units / second (0 = still; WARP_SPEEDS below)
 *   setFade(a)       0..1 overall opacity
 *   update(dt)       advance by dt seconds (the motion is integrated, so
 *                    the speed can change smoothly without the stars jumping)
 *   resize(w, h, pixelRatio)
 * Drawn with its own camera (`camera`), straight onto the canvas.
 */

export const WARP_DEFAULTS = {
  count: 14000, // stars (phones get fewer: see `forScreen`) — the calm field is dense, like the reference
  near: 0.35, // closest a star gets (world units) before it starts over far away
  depth: 14, // how deep the field is (world units)
  fov: 70, // the field's lens (degrees, vertical)
  streak: 0.035, // a streak's length = speed × this (seconds of travel it shows)
  width: 1.6, // CSS px: a far star's width (nearer ones are up to `nearWidth` × wider)
  nearWidth: 2.2,
  warpShare: 0.05, // at full warp only this share of the stars shows as streaks (the rest fade in as it slows)
  colors: [
    // (the site's blue scale, the same as the particles': src/theme/blues.js)
    [BLUES.white, 0.5], // white #F2F7FD
    [BLUES.light, 0.3], // light blue #7FB0E8
    [BLUES.main, 0.2], // THE blue #2875C8
  ],
}

// speeds (world units / second): the warp, a calm drift (unused by the
// loader since 2026-11-23: it no longer slows down), the rush as the ring opens
export const WARP_SPEEDS = { warp: 22, drift: 0.35, rush: 34 }

export class WarpField {
  constructor(options = {}) {
    this.params = { ...WARP_DEFAULTS, ...options }
    const p = this.params
    this.camera = new THREE.PerspectiveCamera(p.fov, 1, 0.01, 100)
    this.camera.position.set(0, 0, 0)
    this.travel = 0
    this.speed = 0

    const count = p.count
    // a quad per star: 4 corners (tail/head × left/right side), 2 triangles
    const star = new Float32Array(count * 4 * 4)
    const corner = new Float32Array(count * 4 * 2)
    const colour = new Float32Array(count * 4 * 3)
    const index = new Uint32Array(count * 6)
    const palette = p.colors.map(([hex, w]) => [new THREE.Color(hex), w])
    const total = palette.reduce((s, [, w]) => s + w, 0)
    const rand = mulberry32(11)
    const corners = [[0, -1], [0, 1], [1, -1], [1, 1]]
    for (let i = 0; i < count; i++) {
      // where the star sits across the view (x, y in -1..1 of the far plane,
      // a little beyond it so the edges never empty), its depth phase and a
      // random number of its own
      const sx = (rand() * 2 - 1) * 1.05
      const sy = (rand() * 2 - 1) * 1.05
      const z0 = rand()
      const r = rand()
      let pick = rand() * total
      let c = palette[palette.length - 1][0]
      for (const [col, w] of palette) {
        pick -= w
        if (pick <= 0) {
          c = col
          break
        }
      }
      for (let k = 0; k < 4; k++) {
        const v = i * 4 + k
        star.set([sx, sy, z0, r], v * 4)
        corner.set(corners[k], v * 2)
        // the colour's own sRGB values: the shader outputs them untouched
        const o = c.getRGB(new THREE.Color(), THREE.SRGBColorSpace)
        colour.set([o.r, o.g, o.b], v * 3)
      }
      index.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6)
    }
    const geo = new THREE.BufferGeometry()
    // (position is unused by the shader but three.js wants one for the count)
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 4 * 3), 3))
    geo.setAttribute('aStar', new THREE.BufferAttribute(star, 4))
    geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2))
    geo.setAttribute('aColour', new THREE.BufferAttribute(colour, 3))
    geo.setIndex(new THREE.BufferAttribute(index, 1))

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTravel: { value: 0 },
        uSpeed: { value: 0 },
        uStreak: { value: p.streak },
        uNear: { value: p.near },
        uDepth: { value: p.depth },
        uSpread: { value: new THREE.Vector2(1, 1) },
        uRes: { value: new THREE.Vector2(1, 1) },
        uPx: { value: 1 },
        uWidth: { value: p.width },
        uNearWidth: { value: p.nearWidth },
        uFade: { value: 0 },
        uWarpK: { value: 0 }, // 0 = still … 1 = full warp
        uWarpShare: { value: p.warpShare },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor, // premultiplied additive (light adds up, no dark fringes)
    })
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.frustumCulled = false
    this.scene = new THREE.Scene()
    this.scene.add(this.mesh)
  }

  /** Fewer stars on small screens (same density, less work). */
  static forScreen(w, h) {
    const area = (w * h) / (1440 * 900)
    return { count: Math.round(THREE.MathUtils.clamp(WARP_DEFAULTS.count * Math.sqrt(area), 5000, WARP_DEFAULTS.count)) }
  }

  resize(w, h, pixelRatio = 1) {
    const u = this.material.uniforms
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    const tan = Math.tan(THREE.MathUtils.degToRad(this.params.fov / 2))
    const far = this.params.near + this.params.depth
    // x / y of a star = its spot × half the view at the far plane: the far
    // stars cover the screen, the near ones stream off its edges
    u.uSpread.value.set(far * tan * (w / h), far * tan)
    u.uRes.value.set(w * pixelRatio, h * pixelRatio)
    u.uPx.value = pixelRatio
  }

  setSpeed(s) {
    this.speed = s
  }

  setFade(a) {
    this.material.uniforms.uFade.value = a
  }

  update(dt) {
    this.travel += (this.speed * Math.min(dt, 0.1)) / this.params.depth
    this.travel %= 1000
    const u = this.material.uniforms
    u.uTravel.value = this.travel
    u.uSpeed.value = this.speed
    u.uWarpK.value = Math.min(1, this.speed / WARP_SPEEDS.warp)
  }

  render(renderer) {
    renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}

const VERT = /* glsl */ `
attribute vec4 aStar;    // x, y across the view (-1..1), depth phase, random
attribute vec2 aCorner;  // x: 0 = tail, 1 = head · y: -1 / 1 = side
attribute vec3 aColour;
uniform float uTravel, uSpeed, uStreak, uNear, uDepth, uPx, uWidth, uNearWidth, uFade, uWarpK, uWarpShare;
uniform vec2 uSpread, uRes;
varying vec3 vColour;
varying vec2 vP;     // this corner in the streak's own frame, device px: x along (tail 0 → head len), y across
varying float vLen;  // the streak's length, device px
varying float vW;    // its half-width, device px
varying float vAlpha;

void main() {
  // depth phase: 1 = far away … 0 = at the camera; every star keeps flying
  // in and starts over far away (fract)
  float z = fract(aStar.z - uTravel);
  float dHead = uNear + z * uDepth;
  float dTail = dHead + uSpeed * uStreak; // where it was a moment ago (further away)
  vec3 at = vec3(aStar.xy * uSpread, 0.0);
  vec4 cH = projectionMatrix * vec4(at.xy, -dHead, 1.0);
  vec4 cT = projectionMatrix * vec4(at.xy, -dTail, 1.0);
  vec2 sH = cH.xy / cH.w * uRes * 0.5;
  vec2 sT = cT.xy / cT.w * uRes * 0.5;
  vec2 dir = sH - sT;
  float len = length(dir);
  vec2 nd = len > 1e-3 ? dir / len : vec2(1.0, 0.0);
  vec2 side = vec2(-nd.y, nd.x);
  // nearer stars are wider and brighter
  float nearness = 1.0 - z;
  float w = uWidth * uPx * 0.5 * mix(1.0, uNearWidth, nearness * nearness);
  // the quad: the segment, plus a half-width cap at each end (round ends —
  // with no speed it is just a round dot)
  vec2 p = mix(sT, sH, aCorner.x) + nd * (aCorner.x * 2.0 - 1.0) * w + side * aCorner.y * w;
  gl_Position = vec4(p / (uRes * 0.5), 0.0, 1.0);
  vP = vec2(aCorner.x * len + (aCorner.x * 2.0 - 1.0) * w, aCorner.y * w);
  vLen = len;
  vW = w;
  vColour = aColour;
  // fade in from the far end and out right at the camera (no popping), a
  // little twinkle, dimmer far away
  float twinkle = 0.75 + 0.25 * fract(aStar.w * 91.7);
  vAlpha = smoothstep(1.0, 0.85, z) * smoothstep(0.0, 0.04, z) * mix(0.7, 1.0, nearness) * twinkle * uFade;
  // at warp only some stars streak (sparse, like the reference); the rest
  // fade in as it slows into the field
  vAlpha *= mix(1.0, step(fract(aStar.w * 13.37), uWarpShare), uWarpK);
}
`

const FRAG = /* glsl */ `
varying vec3 vColour;
varying vec2 vP;
varying float vLen;
varying float vW;
varying float vAlpha;
void main() {
  // distance from this pixel to the streak's centre line (round caps)
  float t = clamp(vP.x, 0.0, vLen);
  float d = length(vec2(vP.x - t, vP.y));
  // a crisp edge: about one device pixel of anti-aliasing
  float edge = clamp(vW - d + 0.5, 0.0, 1.0);
  // brightest at the head, fading toward the tail (motion blur)
  float along = vLen > 0.5 ? mix(0.15, 1.0, clamp(vP.x / vLen, 0.0, 1.0)) : 1.0;
  float a = edge * along * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColour * a, min(a, 1.0)); // premultiplied
}
`

function mulberry32(a) {
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
