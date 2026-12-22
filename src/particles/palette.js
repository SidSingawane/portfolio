import * as THREE from 'three'
import { config } from '../config.js'

const _color = new THREE.Color()
const _hsl = { h: 0, s: 0, l: 0 }

/**
 * Fills `array` (length count * 3) with palette colours.
 *
 * Colours are stored as plain sRGB 0..1 values — exactly the hex you picked —
 * and the shaders output them untouched, so what you set in config.js is
 * what you see on screen.
 */
export function fillPaletteColors(array, count, random = Math.random) {
  const { colors, jitter } = config.palette
  const total = colors.reduce((sum, c) => sum + c.weight, 0)

  for (let i = 0; i < count; i++) {
    // Pick a palette entry according to its weight (45% / 40% / 15% …)
    let pick = random() * total
    let entry = colors[colors.length - 1]
    for (let j = 0; j < colors.length; j++) {
      pick -= colors[j].weight
      if (pick <= 0) {
        entry = colors[j]
        break
      }
    }

    // Small random shift in hue / saturation / lightness so it feels organic
    _color.set(entry.hex)
    _color.getHSL(_hsl, THREE.SRGBColorSpace)
    _color.setHSL(
      (_hsl.h + (random() - 0.5) * 2 * jitter.h + 1) % 1,
      THREE.MathUtils.clamp(_hsl.s + (random() - 0.5) * 2 * jitter.s, 0, 1),
      THREE.MathUtils.clamp(_hsl.l + (random() - 0.5) * 2 * jitter.l, 0, 1),
      THREE.SRGBColorSpace,
    )

    const o = _color.getRGB(_color, THREE.SRGBColorSpace) // sRGB 0..1
    array[i * 3 + 0] = o.r
    array[i * 3 + 1] = o.g
    array[i * 3 + 2] = o.b
  }
  return array
}
