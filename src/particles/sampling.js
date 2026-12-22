import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js'

const _p = new THREE.Vector3()

/**
 * Turns a loaded glTF scene into ONE geometry (positions only, plain
 * Float32 triangles) with every mesh's transform baked in.
 *
 * MeshSurfaceSampler reads raw geometry and ignores mesh transforms, so this
 * step is what keeps multi-part models assembled correctly. Each vertex is
 * read through mesh.getVertexPosition(), which also handles compressed /
 * quantized positions (gltfpack, meshopt), interleaved buffers, morph
 * targets and — for rigged models — the skinned pose three would render.
 */
export function bakeSceneGeometry(root) {
  root.updateMatrixWorld(true)
  const chunks = []
  let total = 0
  const instanceMatrix = new THREE.Matrix4()
  const combined = new THREE.Matrix4()

  const take = (mesh, matrix) => {
    const index = mesh.geometry.index
    const n = index ? index.count : mesh.geometry.getAttribute('position').count
    const out = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(index ? index.getX(i) : i, _p)
      _p.applyMatrix4(matrix).toArray(out, i * 3)
    }
    chunks.push(out)
    total += out.length
  }

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry?.getAttribute('position')) return
    if (obj.isInstancedMesh) {
      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, instanceMatrix)
        take(obj, combined.multiplyMatrices(obj.matrixWorld, instanceMatrix))
      }
    } else {
      take(obj, obj.matrixWorld)
    }
  })

  if (total === 0) throw new Error('model contains no meshes')
  // One flat, non-indexed Float32 triangle list — nothing that can fail to merge.
  const positions = new Float32Array(total)
  let offset = 0
  for (const c of chunks) {
    positions.set(c, offset)
    offset += c.length
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return geometry
}

const _n = new THREE.Vector3()

/**
 * Sample `count` points from a geometry's surface (area-weighted) into
 * `points` at `offset`, plus each point's surface normal (which way the
 * surface faces) into `normals` — the shader uses it for lighting.
 */
function sampleInto(geometry, count, points, normals, offset) {
  if (count <= 0) return
  const sampler = new MeshSurfaceSampler(new THREE.Mesh(geometry)).build()
  for (let i = 0; i < count; i++) {
    sampler.sample(_p, _n)
    const k = (offset + i) * 3
    _p.toArray(points, k)
    _n.normalize().toArray(normals, k)
  }
}

/** Sample a glTF scene: one merged geometry, area-weighted across all meshes. */
export function sampleScene(root, count) {
  const geometry = bakeSceneGeometry(root)
  const shape = { points: new Float32Array(count * 3), normals: new Float32Array(count * 3) }
  sampleInto(geometry, count, shape.points, shape.normals, 0)
  geometry.dispose()
  return shape
}

/** Sample procedural parts, giving each part its own share of the particles. */
export function sampleParts(parts, count) {
  const shape = { points: new Float32Array(count * 3), normals: new Float32Array(count * 3) }
  let offset = 0
  parts.forEach((part, i) => {
    const n = i === parts.length - 1 ? count - offset : Math.round(part.share * count)
    sampleInto(part.geometry, n, shape.points, shape.normals, offset)
    offset += n
    part.geometry.dispose()
  })
  return shape
}

/**
 * Centre a sampled shape on the origin and scale it so its largest side
 * equals `fitSize`. Optional `rotation` (radians, XYZ) fixes models exported
 * with a different "up" axis — normals are rotated along with the points.
 */
export function normalizeShape({ points, normals }, fitSize, rotation) {
  if (rotation && (rotation[0] || rotation[1] || rotation[2])) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation))
    for (let i = 0; i < points.length; i += 3) {
      _p.fromArray(points, i).applyMatrix4(m).toArray(points, i)
      _n.fromArray(normals, i).applyMatrix4(m).toArray(normals, i) // pure rotation: safe for normals
    }
  }
  const box = new THREE.Box3()
  for (let i = 0; i < points.length; i += 3) box.expandByPoint(_p.fromArray(points, i))
  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  const scale = fitSize / Math.max(size.x, size.y, size.z, 1e-6)
  for (let i = 0; i < points.length; i += 3) {
    points[i] = (points[i] - center.x) * scale
    points[i + 1] = (points[i + 1] - center.y) * scale
    points[i + 2] = (points[i + 2] - center.z) * scale
  }
  return { points, normals }
}

/**
 * Random points inside the camera's view, stored in "screen space":
 *   x, y = position across the screen (-1 … 1, times `overscan`)
 *   z    = distance in front of the camera (depthNear … depthFar)
 * The shaders turn these into world positions using the CURRENT aspect
 * ratio (uniform uFrustum), so the field always fills the screen — even
 * after a resize or rotating a phone. Used for the scatter state and stars.
 */
export function createViewVolume(count, { depthNear, depthFar, depthBias = 1, overscan = 1 }) {
  const out = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    // depthBias > 1 skews toward the far end (more distant, fainter dots).
    const t = Math.pow(Math.random(), 1 / depthBias)
    out[i * 3 + 0] = (Math.random() * 2 - 1) * overscan
    out[i * 3 + 1] = (Math.random() * 2 - 1) * overscan
    out[i * 3 + 2] = depthNear + (depthFar - depthNear) * t
  }
  return out
}

/** Half-width / half-height of the view at 1 unit of distance (for uFrustum). */
export function frustumScale(camera, target) {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  return target.set(tanHalf * camera.aspect, tanHalf)
}
