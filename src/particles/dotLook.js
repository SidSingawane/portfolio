import * as THREE from 'three'
import { config, prefersReducedMotion } from '../config.js'

/**
 * The loading sphere's look on the page's particles (config.dotLook →
 * src/shaders/dotLook.glsl). Each section has its own values (the user's
 * sphere numbers, config.LOOK_VALUES, with that section's `look` overrides);
 * the shaders get them packed into five vec4s per target (LOOK_SLOTS).
 */

/** The order the values are packed in: five vec4s, read by dotLook.glsl. */
export const LOOK_SLOTS = [
  ['size', 'sizeJitter', 'minSize', 'softness'],
  ['backSize', 'back', 'rim', 'rimPow'],
  ['twinkle', 'twinkleSpeed', 'dimSpread', 'gain'],
  ['polePow', 'poleFloor', 'jitter', 'bandStrength'],
  ['floor', 'floorBottom', 'densityPow', 'gap'],
]

/** A fresh values object: the page-wide values with `overrides` on top. */
export function makeLook(overrides = {}) {
  const look = { ...config.dotLook.values, ...overrides }
  // reduced motion: nothing flickers or wanders on its own
  if (prefersReducedMotion) Object.assign(look, { twinkle: 0, jitter: 0 })
  return look
}

/** Five Vector4s for a uniform array (filled by packLook). */
export const lookArray = () => LOOK_SLOTS.map(() => new THREE.Vector4())

/** Writes `look` into a uniform array made by lookArray(). */
export function packLook(look, out) {
  for (let i = 0; i < LOOK_SLOTS.length; i++) {
    const [a, b, c, d] = LOOK_SLOTS[i]
    out[i].set(look[a], look[b], look[c], look[d])
  }
  return out
}

/**
 * Uniforms every particle shader with the look needs: on/off and the
 * colour-by-height settings (shared by the whole page). Colours are passed as
 * the hex's own sRGB values; the shaders output them untouched, exactly like
 * the sphere.
 */
export function lookUniforms(look = config.dotLook) {
  const on = look.enabled ? 1 : 0
  return {
    uLookOn: { value: on },
    uLookColor: { value: on && look.colorByHeight ? 1 : 0 },
    uLookTop: { value: raw(look.top) },
    uLookCap: { value: raw(look.cap) },
    uLookAccent: { value: raw(look.accent) },
    uLookBottom: { value: raw(look.bottom) },
    uLookMix: { value: new THREE.Vector3(look.capFrom, look.accentShare, look.cross) },
  }
}

function raw(hex) {
  const c = new THREE.Color(hex)
  const o = c.getRGB(c, THREE.SRGBColorSpace)
  return new THREE.Vector3(o.r, o.g, o.b)
}
