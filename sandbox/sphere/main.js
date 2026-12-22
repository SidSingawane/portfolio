import * as THREE from 'three'
import { DotSphere, SPHERE_DEFAULTS } from '../../src/site/dotSphere.js'

const q = new URLSearchParams(location.search)
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true })
renderer.setClearColor(0x000000, 1)
const view = document.getElementById('view')
const stage = document.getElementById('stage')
const refGif = document.getElementById('refGif')
stage.appendChild(renderer.domElement)
// side-by-side with the reference GIF (on by default; ?compare=0 or C to turn off)
if (q.get('compare') === '0') view.classList.remove('compare')

const scene = new THREE.Scene()
// a close, wide lens (the reference's front dots move ~2× faster than the back ones,
// i.e. the camera sits ~3 radii away)
const camera = new THREE.PerspectiveCamera(Number(q.get('fov')) || 66, 1, 0.05, 100)
const sphere = new DotSphere()
scene.add(sphere.group)
// recording framing by default; ?fit=0.5 etc to try other sizes

// framing: the sphere's radius takes this share of half the screen height
// (the reference GIF: 163 px radius in a 600 px tall frame → 0.543)
let fit = Number(q.get('fit')) || 0.546
// offset of the centre, as a share of the height (reference: centre sits 10 px above middle, 17 px right)
const offset = { x: Number(q.get('ox') ?? 0), y: Number(q.get('oy') ?? 0) }

// where the sphere sits in the reference GIF (1000×600 frame): centre and radius in GIF pixels
const REF = { w: 1000, h: 600, cx: 500, cy: 300, r: 163 }

function resize() {
  // stack the two panes on a portrait screen, side by side otherwise
  view.classList.toggle('stack', view.clientWidth < view.clientHeight)
  const w = stage.clientWidth, h = stage.clientHeight
  const dpr = Math.min(devicePixelRatio, 2)
  renderer.setPixelRatio(dpr)
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  // distance so that the sphere's silhouette radius = fit × half of the shorter side
  const f = fit * Math.min(1, w / h)
  const t = f * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  const d = Math.sqrt(1 + 1 / (t * t))
  camera.position.set(0, 0, d)
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
  camera.setViewOffset(w, h, -offset.x * h, offset.y * h, w, h)
  sphere.setScreenRadius((f * h) / 2)
  // scale the GIF so its sphere is the same size as the rebuild's, and centre it the same way
  const s = (f * h) / 2 / REF.r
  Object.assign(refGif.style, {
    width: `${REF.w * s}px`, height: `${REF.h * s}px`,
    transform: `translate(${-REF.cx * s - offset.x * h}px, ${-REF.cy * s - offset.y * h}px)`,
  })
}
function toggleCompare() { view.classList.toggle('compare'); resize(); frame() }
addEventListener('resize', resize)
// the panel opening/closing or the reference pane toggling also changes the stage size
new ResizeObserver(() => { resize(); frame() }).observe(stage)
resize()

// time: real time by default; the test harness freezes it and steps it
let manual = null
const start = performance.now()
let burstAt = -1 // preview the loader's exit: B key or the panel button
function frame() {
  const t = manual ?? (performance.now() - start) / 1000
  sphere.update(t, renderer.getPixelRatio())
  if (burstAt >= 0) {
    const b = (performance.now() - burstAt) / 1000
    const fly = 1 - Math.pow(1 - Math.min(1, Math.max(0, (b - 0.15) / (1.7 * 0.7))), 2)
    sphere.group.scale.setScalar(1 + 0.14 * (1 - Math.pow(1 - Math.min(1, b / 0.35), 3)))
    sphere.setBurst(1, fly)
    if (b > 2.6) { burstAt = -1; sphere.group.scale.setScalar(1); sphere.setBurst(1, 0) }
  }
  renderer.render(scene, camera)
}
renderer.setAnimationLoop(frame)

window.__sphere = {
  sphere,
  params: sphere.params,
  set(changes) { sphere.apply(changes); buildPanel(); frame() },
  setTime(t) { manual = t; frame() },
  setFit(f) { fit = f; resize(); frame() },
  setFov(f) { camera.fov = f; resize(); frame() },
  burst() { burstAt = performance.now() },
}

// ── tuning panel ────────────────────────────────────────────────
const RANGES = {
  count: [2000, 40000, 500], floor: [0, 1, 0.01], floorBottom: [0, 1, 0.01], densityPow: [0, 10, 0.1], gap: [0, 0.5, 0.01], capShare: [0, 1, 0.01], capAngle: [3, 60, 1], thickness: [0, 0.4, 0.005], shellPow: [0.2, 6, 0.1], wobble: [0, 0.15, 0.005],
  spin: [0, 1, 0.005], size: [0.3, 6, 0.05], minSize: [0, 4, 0.05], softness: [0.5, 12, 0.1], sizeJitter: [0, 1, 0.01], polePow: [0, 8, 0.1], poleFloor: [0, 0.3, 0.005],
  rim: [0, 3, 0.05], rimPow: [0.5, 6, 0.1], back: [0, 1, 0.01], backSize: [0.3, 1, 0.01], gain: [0, 5, 0.05],
  twinkle: [0, 1, 0.01], dimSpread: [0, 1, 0.01], capFrom: [0, 1, 0.01], yellowShare: [0, 1, 0.01], whiteShare: [0, 1, 0.01], twinkleSpeed: [0, 8, 0.1], jitter: [0, 0.03, 0.001], hueJitter: [0, 1, 0.01],
}
const panel = document.getElementById('panel')
if (q.get('ui') === '0') panel.classList.add('hidden')
function buildPanel() {
  panel.innerHTML = ''
  for (const key of Object.keys(SPHERE_DEFAULTS)) {
    const v = sphere.params[key]
    const label = document.createElement('label')
    const isColor = typeof v === 'string'
    label.innerHTML = `<span>${key}</span><output>${isColor ? '' : v}</output>`
    const input = document.createElement('input')
    if (isColor) {
      input.type = 'color'
      input.value = v
    } else {
      const [min, max, step] = RANGES[key]
      Object.assign(input, { type: 'range', min, max, step, value: v })
    }
    input.addEventListener('input', () => {
      const val = isColor ? input.value : Number(input.value)
      sphere.apply({ [key]: val })
      if (!isColor) label.querySelector('output').textContent = val
    })
    label.appendChild(input)
    panel.appendChild(label)
  }
  const hide = document.createElement('button')
  hide.textContent = 'Hide panel (press H)'
  hide.onclick = () => panel.classList.add('hidden')
  panel.prepend(hide)
  const boom = document.createElement('button')
  boom.textContent = 'Preview burst (B)'
  boom.onclick = () => window.__sphere.burst()
  panel.appendChild(boom)
  const copy = document.createElement('button')
  copy.textContent = 'Copy settings'
  copy.onclick = () => navigator.clipboard?.writeText(JSON.stringify(sphere.params, null, 2))
  panel.appendChild(copy)
  const cmp = document.createElement('button')
  cmp.textContent = 'Show / hide reference (C)'
  cmp.onclick = toggleCompare
  panel.appendChild(cmp)
  const reset = document.createElement('button')
  reset.textContent = 'Reset to defaults (R)'
  reset.onclick = () => resetAll()
  panel.appendChild(reset)
}
// back to the shipped values (the ones the loader uses)
function resetAll() {
  sphere.apply({ ...SPHERE_DEFAULTS })
  buildPanel()
}
buildPanel()
addEventListener('keydown', (e) => { if (e.key === 'h' || e.key === 'H') panel.classList.toggle('hidden'); if (e.key === 'b' || e.key === 'B') window.__sphere.burst(); if (e.key === 'r' || e.key === 'R') resetAll(); if (e.key === 'c' || e.key === 'C') toggleCompare() })
