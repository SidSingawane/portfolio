import * as THREE from 'three'
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js'
import { sampleParts } from './sampling.js'

/**
 * Turns a flat SVG logo into a 3D particle shape ({ points, normals }).
 *
 *   SVG text → SVGLoader → filled shapes (holes kept, e.g. letter counters)
 *   → ExtrudeGeometry (real thickness + a small bevel)
 *   → split the surface into front / sides+bevel / back
 *   → sample each part with its own share of the particles (front-heavy,
 *     so the letters read clearly), using the shared sampleParts() helper.
 *
 * The result is centred and sized later by normalizeShape(), like every model.
 */
export function svgToShape(svgText, count, opts = {}) {
  const { depth = 0.17, bevel = 0.025, bevelSegments = 3, curveSegments = 16, shares = [0.6, 0.35, 0.05] } = opts
  const data = new SVGLoader().parse(svgText) // the clipPath is ignored: only the filled paths are used
  const shapes = []
  for (const path of data.paths) {
    // toShapes() reads the path's fill rule, so holes stay holes
    // (r186: SVGLoader.createShapes() only forwards here, with a deprecation warning)
    for (const s of path.toShapes()) shapes.push(s)
  }
  if (!shapes.length) throw new Error('[svgShape] no filled shapes in the SVG')

  // Thickness and bevel relative to the logo's height (SVG units)
  const box = new THREE.Box2()
  for (const s of shapes) for (const p of s.getPoints()) box.expandByPoint(p)
  const height = box.max.y - box.min.y
  const bevelSize = height * bevel
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: height * depth,
    bevelEnabled: true,
    bevelThickness: bevelSize,
    bevelSize,
    bevelOffset: -bevelSize, // keep the outline where it is (holes don't shrink)
    bevelSegments,
    curveSegments,
  })
  // SVG's y axis points DOWN — flip it so the logo isn't upside down.
  geometry.scale(1, -1, 1)

  const parts = splitByFacing(geometry)
  geometry.dispose()
  return sampleParts(
    [
      { geometry: parts.front, share: shares[0] },
      { geometry: parts.sides, share: shares[1] },
      { geometry: parts.back, share: shares[2] },
    ],
    count,
  )
}

/**
 * Fallback if SVGLoader can't read the file: draw the SVG on a big canvas
 * and place particles on its filled pixels (outline pixels preferred,
 * holes stay empty), with a random depth inside the logo's thickness.
 */
export async function svgRasterShape(svgText, count, { depth = 0.17, edgeShare = 0.45, size = 2048 } = {}) {
  const img = new Image()
  img.src = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
  await img.decode()
  const aspect = img.naturalWidth / img.naturalHeight || 1
  const w = aspect >= 1 ? size : Math.round(size * aspect)
  const h = aspect >= 1 ? Math.round(size / aspect) : size
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, w, h)
  URL.revokeObjectURL(img.src)
  const alpha = ctx.getImageData(0, 0, w, h).data
  const filled = (x, y) => x >= 0 && y >= 0 && x < w && y < h && alpha[(y * w + x) * 4 + 3] > 127
  const inside = []
  const edge = []
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (!filled(x, y)) continue
      const isEdge = !filled(x + 3, y) || !filled(x - 3, y) || !filled(x, y + 3) || !filled(x, y - 3)
      ;(isEdge ? edge : inside).push(x, y)
    }
  }
  if (!inside.length && !edge.length) throw new Error('[svgShape] the SVG rendered no pixels')
  const points = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const thickness = h * depth
  for (let i = 0; i < count; i++) {
    const list = edge.length && (Math.random() < edgeShare || !inside.length) ? edge : inside
    const k = Math.floor(Math.random() * (list.length / 2)) * 2
    points[i * 3] = list[k] + Math.random() * 2
    points[i * 3 + 1] = -(list[k + 1] + Math.random() * 2) // canvas y points down
    points[i * 3 + 2] = (Math.random() - 0.5) * thickness
    normals[i * 3 + 2] = 1 // faces the camera
  }
  return { points, normals }
}

/** Split a geometry's triangles into front (+z), back (−z) and the rest (sides + bevel). */
function splitByFacing(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  const pos = g.getAttribute('position')
  const nrm = g.getAttribute('normal')
  const buckets = { front: [[], []], sides: [[], []], back: [[], []] }
  for (let i = 0; i < pos.count; i += 3) {
    // Which way does this triangle face? (average of its 3 vertex normals, z part)
    const z = (nrm.getZ(i) + nrm.getZ(i + 1) + nrm.getZ(i + 2)) / 3
    const key = z > 0.9 ? 'front' : z < -0.9 ? 'back' : 'sides'
    for (let j = 0; j < 3; j++) {
      buckets[key][0].push(pos.getX(i + j), pos.getY(i + j), pos.getZ(i + j))
      buckets[key][1].push(nrm.getX(i + j), nrm.getY(i + j), nrm.getZ(i + j))
    }
  }
  const out = {}
  for (const key of Object.keys(buckets)) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buckets[key][0], 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(buckets[key][1], 3))
    out[key] = geo
  }
  if (g !== geometry) g.dispose()
  return out
}
