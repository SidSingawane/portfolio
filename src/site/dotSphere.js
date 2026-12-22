import * as THREE from 'three'

/**
 * DotSphere: a slowly spinning sphere of soft glowing dots, after the
 * reference recording the user shared on 2026-11-22 (ref/), now in the user's
 * own colours: a blue (#2875c8) top half, a white bottom half, the equator nearly
 * dark, the dots crowding toward the poles, filling a thick shell, and a
 * twinkle. Colours and shape all come from SPHERE_DEFAULTS.
 *
 * Used by the loading screen (revealGL.js, behind the mark and the counter)
 * and by the tuning sandbox (sandbox/sphere/, dev only), so both stay in step.
 *
 *   const s = new DotSphere()
 *   scene.add(s.group)              // scale the group to the radius you want
 *   s.setScreenRadius(px)           // its on-screen radius in CSS px (dot size follows)
 *   s.update(seconds, pixelRatio)   // every frame
 *   s.setBurst(appear, fly)         // 0..1 fade-in; 0..1 swell into dust
 *
 * Dots are premultiplied and added (One/One), so they work on an opaque canvas
 * and on a transparent one laid over the page alike.
 */
// First matched to the reference GIF the user shared on 2026-11-22
// (pinimg c523a1f7…, 1000×600, sphere radius 163 px); these values are the
// user's own tuning from the sandbox on top of that: larger crisp dots, a
// stronger twinkle and a slight wander; coloured blue #2875c8 on top and
// white below (2026-11-23: blue + white on the loader and every screen).
export const SPHERE_DEFAULTS = {
  count: 5400,       // dots spread over the sphere (plus the pole packs below)
  floor: 0.12,       // keep-chance of an equator dot vs a pole dot, top half (density falls toward the equator)
  floorBottom: 0.16, // same for the bottom half
  densityPow: 1,     // how fast density rises toward the poles
  gap: 0.4,          // a nearly empty band at the equator (half-width, in height)
  capShare: 0.11,    // extra dots (share of count) packed round each pole
  capAngle: 21,      // degrees from the pole that pack spreads over (denser toward the pole)
  thickness: 0.4,    // shell depth: dots fill radius (1 - thickness)..1 …
  shellPow: 6,       // … mostly at the surface, with a tail of deeper, slower-moving dots
  wobble: 0,         // low-frequency bumps in the surface (0 = a clean circle)
  spin: 0.25,        // rad/s round the vertical axis (one turn ≈ 25 s); seen through a close, wide
                     // lens (fov 66°, ~3 radii away) the front sweeps ~2× faster than the back
  size: 5.1,         // dot sprite diameter in CSS px when the sphere's radius is 163 px (scales with it)
  minSize: 0,        // never smaller than this many CSS px
  softness: 12,      // gaussian falloff across the sprite (higher = smaller, crisper core)
  sizeJitter: 0.08,  // ± share of random size variation
  polePow: 0,        // brightness ∝ |y|^polePow …
  poleFloor: 0.3,    // … but never below this
  rim: 0.2,          // extra brightness where the surface turns edge-on
  rimPow: 0.5,
  back: 0.7,         // brightness of the far side (0..1)
  backSize: 0.88,    // dot size on the far side
  gain: 1.45,        // overall brightness
  dimSpread: 0.42,   // 0 = every dot equally bright, 1 = some dots fade to nothing
  twinkle: 0.7,      // 0 = steady, 1 = full blink
  twinkleSpeed: 3,
  jitter: 0.03,      // tiny wander of each dot (in radii)
  topColor: '#2875c8',   // top half at mid-height: THE blue
  capColor: '#5b9be0',   // top half near the pole: a lighter blue next to it
  capFrom: 0.55,     // height where the mid colour starts turning into the cap colour
  yellowColor: '#1d5ea8',// a share of top-half dots take this accent (a deeper blue; was teal #00566b)
  yellowShare: 0.25,
  whiteShare: 0.08,  // share of the top half's dots that take the bottom colour
  bottomColor: '#f2f7fd',// the bottom half: white (2026-11-23: blue + white everywhere; was orange #c86028)
  hueJitter: 0,      // unused (kept so saved settings still load)
}

export class DotSphere {
  constructor(options = {}) {
    this.params = { ...SPHERE_DEFAULTS, ...options }
    this.group = new THREE.Group()
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uScale: { value: 1 }, // sphere's on-screen radius ÷ 163 px (the reference GIF), scales the dots
        uMinSize: { value: 3 },
        uSize: { value: 0 },
        uSizeJitter: { value: 0 },
        uPolePow: { value: 0 },
        uPoleFloor: { value: 0 },
        uRim: { value: 0 },
        uRimPow: { value: 0 },
        uBack: { value: 0 },
        uBackSize: { value: 0 },
        uGain: { value: 0 },
        uTwinkle: { value: 0 },
        uTwinkleSpeed: { value: 0 },
        uJitter: { value: 0 },
        uTop: { value: new THREE.Color() },
        uCap: { value: new THREE.Color() },
        uBottom: { value: new THREE.Color() },
        uHueJitter: { value: 0 },
        uDimSpread: { value: 0 },
        uSoftness: { value: 3.2 },
        uYellow: { value: new THREE.Color() },
        uYellowShare: { value: 0 },
        uWhiteShare: { value: 0 },
        uCapFrom: { value: 0.55 },
        uOpacity: { value: 1 },
        uFly: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor, // premultiplied additive
    })
    this.points = null
    this.build()
    this.apply()
  }

  /** (Re)generate the dots. Only count / floor / densityPow / thickness need this. */
  build() {
    const p = this.params
    const rand = mulberry32(7)
    const pos = []
    const seed = []
    let guard = 0
    while (pos.length / 3 < p.count && guard++ < p.count * 40) {
      // uniform direction
      const y = rand() * 2 - 1
      const a = rand() * Math.PI * 2
      const r = Math.sqrt(1 - y * y)
      const fl = y > 0 ? p.floor : p.floorBottom
      let keep = fl + (1 - fl) * Math.pow(Math.abs(y), p.densityPow)
      if (p.gap > 0) keep *= 0.15 + 0.85 * smooth01(Math.abs(y) / p.gap)
      if (rand() > keep) continue
      const dx = Math.cos(a) * r, dz = Math.sin(a) * r
      const rad = (1 - p.thickness * Math.pow(rand(), p.shellPow)) * (1 + p.wobble * lumpy(dx, y, dz))
      pos.push(dx * rad, y * rad, dz * rad)
      seed.push(rand(), rand(), rand(), rand())
    }
    // the pole packs: extra dots within capAngle of each pole, thickest at the pole
    const caps = Math.round(p.count * p.capShare)
    const cosMax = Math.cos(THREE.MathUtils.degToRad(p.capAngle))
    for (let i = 0; i < caps; i++) {
      const sign = i % 2 ? -1 : 1
      const y = 1 - (1 - cosMax) * Math.pow(rand(), 1.6)
      const a = rand() * Math.PI * 2
      const r = Math.sqrt(1 - y * y)
      const dx = Math.cos(a) * r, dz = Math.sin(a) * r
      const rad = (1 - p.thickness * 0.5 * Math.pow(rand(), p.shellPow)) * (1 + p.wobble * lumpy(dx, sign * y, dz))
      pos.push(dx * rad, sign * y * rad, dz * rad)
      seed.push(rand(), rand(), rand(), rand())
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4))
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.2)
    if (this.points) {
      this.points.geometry.dispose()
      this.points.geometry = geo
    } else {
      this.points = new THREE.Points(geo, this.material)
      this.points.frustumCulled = false
      this.group.add(this.points)
    }
    this._built = { count: p.count, floor: p.floor, floorBottom: p.floorBottom, gap: p.gap, capShare: p.capShare, capAngle: p.capAngle, densityPow: p.densityPow, thickness: p.thickness, shellPow: p.shellPow, wobble: p.wobble }
  }

  /** Push params into uniforms (rebuilding the dots only if their layout changed). */
  apply(changes) {
    if (changes) Object.assign(this.params, changes)
    const p = this.params
    const b = this._built
    if (b && (b.count !== p.count || b.floor !== p.floor || b.floorBottom !== p.floorBottom || b.gap !== p.gap || b.capShare !== p.capShare || b.capAngle !== p.capAngle || b.densityPow !== p.densityPow || b.thickness !== p.thickness || b.shellPow !== p.shellPow || b.wobble !== p.wobble)) this.build()
    const u = this.material.uniforms
    u.uSize.value = p.size
    u.uMinSize.value = p.minSize
    u.uSizeJitter.value = p.sizeJitter
    u.uPolePow.value = p.polePow
    u.uPoleFloor.value = p.poleFloor
    u.uRim.value = p.rim
    u.uRimPow.value = p.rimPow
    u.uBack.value = p.back
    u.uBackSize.value = p.backSize
    u.uGain.value = p.gain
    u.uTwinkle.value = p.twinkle
    u.uTwinkleSpeed.value = p.twinkleSpeed
    u.uJitter.value = p.jitter
    // colours go to the screen as written (this shader does no colour-space conversion)
    u.uTop.value.setStyle(p.topColor, THREE.LinearSRGBColorSpace)
    u.uCap.value.setStyle(p.capColor, THREE.LinearSRGBColorSpace)
    u.uBottom.value.setStyle(p.bottomColor, THREE.LinearSRGBColorSpace)
    u.uHueJitter.value = p.hueJitter
    u.uDimSpread.value = p.dimSpread
    u.uYellow.value.setStyle(p.yellowColor, THREE.LinearSRGBColorSpace)
    u.uSoftness.value = p.softness
    u.uYellowShare.value = p.yellowShare
    u.uWhiteShare.value = p.whiteShare
    u.uCapFrom.value = p.capFrom
  }

  /** Tell the sphere its on-screen radius in CSS px, so dots keep their look at any size. */
  setScreenRadius(px) {
    this.material.uniforms.uScale.value = px / 163
  }

  /** appear: 0..1 fade-in. fly: 0..1, the burst — dots swell outward and fade to dust. */
  setBurst(appear, fly = 0) {
    this.material.uniforms.uOpacity.value = appear
    this.material.uniforms.uFly.value = fly
  }

  /** t = seconds. Spin is driven from t so a frame can be reproduced exactly. */
  update(t, pixelRatio = 1) {
    this.material.uniforms.uTime.value = t
    this.material.uniforms.uPixelRatio.value = pixelRatio
    this.points.rotation.y = t * this.params.spin
  }

  dispose() {
    this.points.geometry.dispose()
    this.material.dispose()
  }
}

const VERT = /* glsl */ `
uniform float uScale, uMinSize;
uniform float uTime, uPixelRatio, uSize, uSizeJitter, uPolePow, uPoleFloor, uRim, uRimPow;
uniform float uBack, uBackSize, uGain, uTwinkle, uTwinkleSpeed, uJitter, uHueJitter, uOpacity, uDimSpread, uFly;
uniform vec3 uTop, uCap, uBottom, uYellow;
uniform float uYellowShare, uWhiteShare, uCapFrom;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
varying float vPx;

void main() {
  vec3 p = position;
  // tiny wander so the surface shimmers instead of reading as a rigid shell
  float ph = aSeed.x * 6.2831;
  p += uJitter * vec3(sin(uTime * 0.9 + ph), sin(uTime * 1.1 + ph * 1.7), cos(uTime * 0.8 + ph * 2.3));
  // the burst: each dot flies outward at its own pace (2.5–5.5× the radius)
  p *= 1.0 + uFly * (2.5 + 3.0 * aSeed.x);

  vec3 n = normalize(position);
  float y = n.y;

  vec4 world = modelMatrix * vec4(p, 1.0);
  vec3 nW = normalize(mat3(modelMatrix) * n);
  vec3 toCam = normalize(cameraPosition - world.xyz);
  float facing = dot(nW, toCam);          // 1 = faces you, 0 = edge-on, -1 = far side
  float front = smoothstep(-0.35, 0.35, facing);

  // brightness: poles bright, equator dark; rim brighter; far side dimmer
  float pole = max(pow(abs(y), uPolePow), uPoleFloor);
  float rim = 1.0 + uRim * pow(1.0 - abs(facing), uRimPow);
  float tw = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * uTwinkleSpeed * (0.6 + aSeed.y) + ph * 3.0));
  float own = mix(1.0 - uDimSpread, 1.0, aSeed.y * aSeed.y); // most dots faint, a few bright
  float dust = 1.0 - smoothstep(0.35, 1.0, uFly);
  vAlpha = pole * rim * own * mix(uBack, 1.0, front) * tw * uGain * uOpacity * dust;

  // colour: top half runs from uTop at mid-height to uCap toward the pole,
  // some dots leaning to the accent (uYellow), a few taking the bottom colour;
  // bottom half is uBottom, split sharply at the equator
  float r5 = fract(aSeed.z * 7.13 + aSeed.w * 3.71);
  vec3 warm = mix(uTop, uCap, smoothstep(uCapFrom, 1.0, y));
  warm = mix(warm, uYellow, step(r5, uYellowShare) * (0.5 + 0.5 * aSeed.z));
  warm = mix(warm, uBottom, step(1.0 - uWhiteShare, aSeed.z));
  vColor = y > 0.0 ? warm : uBottom;

  vec4 mv = viewMatrix * world;
  gl_Position = projectionMatrix * mv;
  // perspective scale relative to the sphere centre's depth
  vec4 c = viewMatrix * vec4(modelMatrix[3].xyz, 1.0);
  float persp = min(c.z / mv.z, 3.0);
  // dots flying past a close camera on the burst: fade them before they reach the lens
  vAlpha *= smoothstep(0.12, 0.4, mv.z / c.z);
  float s = uSize * (1.0 + uSizeJitter * (aSeed.w * 2.0 - 1.0)) * mix(uBackSize, 1.0, front) * persp;
  float px = max(s * uScale, uMinSize * persp) * uPixelRatio;
  // a dot smaller than one device pixel still draws one pixel: dim it instead
  if (px < 1.0) { vAlpha *= px * px; px = 1.0; }
  vPx = px;
  gl_PointSize = px;
}
`

const FRAG = /* glsl */ `
uniform float uSoftness;
varying vec3 vColor;
varying float vAlpha;
varying float vPx;
void main() {
  // a tiny gaussian point: the reference's dots measure 40% of the peak one
  // pixel out, 15% on the diagonal, ~4% two pixels out (sigma ≈ 0.75 px)
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-uSoftness * d * d) * vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * a, min(a, 1.0)); // premultiplied

}
`

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// smooth, fixed bumps over the sphere (sum of a few tilted waves), roughly -1..1
function lumpy(x, y, z) {
  return (
    Math.sin(x * 2.1 + y * 1.3 + 0.4) * 0.45 +
    Math.sin(y * 2.7 - z * 1.9 + 1.7) * 0.35 +
    Math.sin(z * 3.3 + x * 2.2 - 0.9) * 0.3 +
    Math.sin((x - y + z) * 4.6 + 2.3) * 0.15
  )
}
function smooth01(t) {
  t = Math.min(1, Math.max(0, t))
  return t * t * (3 - 2 * t)
}
function gauss(rand) {
  const u = Math.max(rand(), 1e-9)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand())
}
