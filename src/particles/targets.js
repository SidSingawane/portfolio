import * as THREE from 'three'
import { config } from '../config.js'

/**
 * ─────────────────────────────────────────────────────────────
 *  TARGET STATES — every shape the one particle system can take.
 *
 *  A "target" is a Float32Array of exactly COUNT × 3 numbers (x, y, z per
 *  particle). The waiting dust, the in-between cluster, the scatter, the
 *  procedural planet and every sampled model all go through buildTarget(),
 *  so the particle count never changes — only where particles go and how
 *  bright they are.
 * ─────────────────────────────────────────────────────────────
 */

const params = new URLSearchParams(window.location.search)

/** The active particle count (desktop / mobile from config.js, ?test, or dev-only ?count=N). */
export const COUNT = params.has('test')
  ? config.particles.testCount
  : import.meta.env.DEV && Number(params.get('count')) > 1000
    ? Math.round(Number(params.get('count')))
    : config.particles.count

/**
 * The painted scenes' own, larger count (config.particles.sceneCount, scaled with
 * COUNT when ?test / ?count change it). The particle system holds this many
 * particles; the ones past COUNT only show on a shape sampled with them.
 */
export const SCENE_COUNT = Math.max(COUNT, Math.round((COUNT * config.particles.sceneCount) / config.particles.count))

/** Surface directions for flat targets (the waiting dust): all face the camera. */
export const FACING_NORMALS = (() => {
  const n = new Float32Array(COUNT * 3)
  for (let i = 0; i < COUNT; i++) n[i * 3 + 2] = 1
  return n
})()

const _origin = new THREE.Vector3().fromArray(config.camera.position)

/**
 * World position of particle i's scatter / parked spot. Mirrors the shader:
 *   origin + (x · z · frustum.x, y · z · frustum.y, −z)
 * where `scatter` holds "screen x, screen y, distance" per particle.
 */
function scatterToWorld(scatter, i, frustum, out, k) {
  const x = scatter[i * 3]
  const y = scatter[i * 3 + 1]
  const z = scatter[i * 3 + 2]
  out[k] = _origin.x + x * z * frustum.x
  out[k + 1] = _origin.y + y * z * frustum.y
  out[k + 2] = _origin.z - z
}

const dev = import.meta.env.DEV
/** Dev check (brief §2.4): every target must be exactly COUNT × 3 long
 *  (`count` × 3 for a shape sampled with its own count — the hero scene). */
function check(name, arr, count = COUNT) {
  if (arr.length !== count * 3) {
    throw new Error(`[targets] ${name} has ${arr.length} values, expected ${count * 3}`)
  }
  if (dev) console.debug(`[targets] ${name}: ${arr.length} values (COUNT ${count} × 3) ✓`)
  return arr
}

/**
 * Build a target state. Always returns Float32Array(COUNT * 3).
 *
 *   buildTarget({ kind: 'shape', name, points })               sampled model / procedural planet
 *                                                              (also an image shape's colours: any COUNT × 3 list)
 *   buildTarget({ kind: 'scatter', name, scatter, frustum })   everyone parked in the starfield
 *
 * 'scatter' parks every particle at its scatter spot (the waiting dust).
 */
export function buildTarget(spec) {
  const { kind, name = kind } = spec

  if (kind === 'shape') {
    // (a shape may bring its own count: a painted scene, SCENE_COUNT)
    const count = spec.count ?? COUNT
    const shape = new Float32Array(count * 3)
    shape.set(spec.points.subarray(0, count * 3))
    return check(name, shape, count)
  }

  const out = new Float32Array(COUNT * 3)

  for (let i = 0; i < COUNT; i++) scatterToWorld(spec.scatter, i, spec.frustum, out, i * 3)
  if (kind === 'scatter') return check(name, out)

  throw new Error(`[targets] unknown kind "${kind}"`)
}

/**
 * Validate a sampled shape ({ points, normals, colors? }) before it's used
 * (brief §2.2). `colors` (one sRGB colour per particle) only exists on
 * shapes sampled from a picture — when present it must be COUNT × 3 too.
 */
export function checkShape(name, shape, count = COUNT) {
  check(`${name} points`, shape.points, count)
  check(`${name} normals`, shape.normals, count)
  if (shape.colors) check(`${name} colors`, shape.colors, count)
  return shape
}
