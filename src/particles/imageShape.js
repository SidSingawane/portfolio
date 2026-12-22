/**
 * Turns a picture with transparency (PNG / WebP / JPEG) into a 3D particle
 * shape that keeps the picture's own colours: { points, normals, colors }.
 *
 *   image bytes → decode → crop + shrink onto a small canvas → read pixels
 *   → a height field: a soft "pillow" grown from the outline (the further a
 *     pixel is from the edge, the further it bulges toward you — so the
 *     silhouette rounds off like a real lump, whatever is bright or dark
 *     inside it) + a little relief from the picture's fine light/dark detail
 *   → particles placed where the picture is opaque (more where it's more
 *     opaque), most on the front surface and a few on a shallower back
 *     surface, so turning the camera shows a solid body, not a flat card.
 *     Each particle gets the surface direction there (for the lighting) and
 *     the colour of its pixel.
 *
 * Why not use brightness as depth? The hero iceberg's brightest part is the
 * glowing cave in its middle — it would bulge out like a dome. The outline
 * decides the volume; brightness only adds small facets on top.
 *
 * Like every shape, the result is centred and sized later by
 * normalizeShape() (ModelLibrary._finish), so the units here are just
 * working-canvas pixels.
 */

/**
 * Every option, with defaults tuned for /assets/iceberg-dark.webp
 * (1039 × 407, the berg above a soft reflection). Override any of them via
 * config.models.<name>.image.
 */
export const IMAGE_DEFAULTS = {
  // ── Which part of the picture ──
  // [x0, y0, x1, y1] as FRACTIONS of the picture. The default keeps the berg
  // and drops the reflection + mist below the waterline (the berg's base sits
  // at ~59% of the height; the old water shader put its line at 62%).
  crop: [0, 0, 1, 0.6],
  // The cropped part is redrawn so its longer side is at most this many px.
  // ~650 px is plenty for 20k particles (≈ 3 opaque pixels per particle) and
  // keeps the maths fast; radii below (smooth, detail) are in these pixels.
  resolution: 640,
  // Pixels less opaque than this are empty (the soft mist and halo).
  alphaMin: 0.3,
  // Particle density ∝ alpha ^ this (1 = by opacity; higher thins out
  // semi-transparent fringes faster).
  alphaPower: 1,
  // Drop stray specks: an opaque pixel needs at least ~30% opaque
  // neighbours within this radius (px) to count (0 = keep everything).
  // Keeps lone dots out of the shape and its measured size.
  despeckle: 2,

  // ── Volume ──
  // Full thickness (front to back) at the thickest point, as a share of the
  // shape's width. 0.16 reads clearly as 3D in the 18° camera swing without
  // turning a wide berg into a ball. 0 = flat: no relief is computed at all
  // (fast — for a big picture that is a scene, not a lump).
  depth: 0.16,
  // How far the back bulges compared with the front (1 = symmetric lens,
  // 0 = flat back). The back is mostly seen edge-on, so it can be shallower.
  backDepth: 0.6,
  // Profile across the edge: 0 = straight ramp (a sharp ridge),
  // 1 = round (circular cross-section, puffy, steep at the outline).
  inflate: 0.85,
  // true = the crop's bottom edge is NOT an outline (the body keeps its full
  // thickness down to the cut, as if it continued under water). false = the
  // shape rounds off at the bottom too, like everywhere else.
  openBottom: false,
  // Blur radius (px) of the pillow before it's used — softens the crease
  // the distance field leaves along the middle of the shape.
  smooth: 3,
  // Relief from the picture's fine light/dark detail, as a share of the full
  // bulge (0 = smooth pillow). It's band-passed (fine blur − coarse blur),
  // so small facets catch the light but a large bright area doesn't bulge.
  luma: 0.3,
  // [fine, coarse] blur radii (px) of that band-pass.
  detail: [1, 8],
  // Share of particles on the back surface (they fill the silhouette when
  // the camera turns; the depth cue dims them).
  backShare: 0.14,
  // Extra particles where the surface is steep (the rounded outline):
  // 0 = even density across the picture, 1 = true surface density
  // (capped at 3×). Gives the silhouette a crisp, solid rim.
  rim: 0.5,
  // Outline for flat pictures (2026-11-22): extra particles along the
  // picture's silhouette — up to (1 + this)× at the very edge, in a thin band
  // — so a figure's outline reads like a drawn stroke, as on a dotted sphere
  // whose border is denser than its face (0 = off). `outlineWidth` = the
  // band's half-width as a share of the picture's width.
  outline: 0,
  outlineWidth: 0.004,
  // how the body is found: opacity blurred over outlineBody (share of the
  // width), and kept where it reaches outlineCut × its peak
  outlineBody: 0.015,
  outlineCut: 0.3,
  // A painted SCENE (with depth: 0) instead of one lump: its dots are set in
  // depth like a stage, so the camera's swing shows space between things
  // rather than a flat card. null = off. All as shares of the picture:
  //   horizon  the row (0 top … 1 bottom) where the ground meets the sky
  //   ground   how far the ground reaches toward the viewer between the
  //            horizon and the bottom edge (share of the picture's WIDTH)
  //   stand    the row whose depth the dense things (figures, clouds) stand at
  //   volume   how thick those dense things are, front to back (share of the width)
  scene: null,

  // ── Colour (sRGB 0..1; the particles add up on black) ──
  // Colour richness: 1 = as in the picture, > 1 = more vivid.
  saturation: 1.2,
  // Brightness × this (dots are tiny and partly see-through, so a picture
  // looks dim as particles unless it's lifted a little).
  colorBoost: 1.4,
  // Darkest particle (luminance). Darker pixels are lifted to it, tinted
  // with the picture's average hue — otherwise dark rock vanishes on black.
  minBrightness: 0.2,
  // Brightness where highlights start to roll off…
  highlight: 0.72,
  // …toward this ceiling, so the bright cave keeps its colour instead of
  // burning to pure white where dots overlap.
  maxBrightness: 0.92,
}

/**
 * Download result → particle shape. Async because the browser decodes the
 * image off the main thread; the sampling itself is a few ms (see
 * shapeFromPixels).
 *
 * @param {ArrayBuffer} buffer   the image file's bytes (PNG / WebP / JPEG)
 * @param {number} count         particles to place (targets.COUNT)
 * @param {object} [options]     see IMAGE_DEFAULTS
 * @returns {Promise<{ points: Float32Array, normals: Float32Array, colors: Float32Array, imageRect: number[] }>}
 *   points / normals / colors: count × 3 each. imageRect: [x0, y0, x1, y1],
 *   the part of the ORIGINAL picture (fractions) the points' x / y span —
 *   use it as a layout anchor's crop to lay the particles exactly over the
 *   <img> (it stops being exact if the model also has a `rotation`).
 */
export async function imageToShape(buffer, count, options = {}) {
  const o = { ...IMAGE_DEFAULTS, ...options }
  const image = await decodeImage(buffer)
  const iw = image.naturalWidth || image.width
  const ih = image.naturalHeight || image.height
  if (!iw || !ih) throw new Error('[imageShape] the image has no size')

  // Crop (fractions → source pixels), then shrink to the working resolution
  const [cx0, cy0, cx1, cy1] = cropRect(o.crop)
  const sw = (cx1 - cx0) * iw
  const sh = (cy1 - cy0) * ih
  const scale = Math.min(1, o.resolution / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high' // a proper downscale: each pixel = the average of its area
  ctx.drawImage(image, cx0 * iw, cy0 * ih, sw, sh, 0, 0, w, h)
  image.close?.() // ImageBitmap: free the decoded copy right away
  const { data } = ctx.getImageData(0, 0, w, h) // straight (not premultiplied) RGBA

  const shape = shapeFromPixels(data, w, h, count, o)
  // Working pixels → fractions of the original picture
  const [bx0, by0, bx1, by1] = shape.bounds
  shape.imageRect = [
    cx0 + (bx0 / w) * (cx1 - cx0),
    cy0 + (by0 / h) * (cy1 - cy0),
    cx0 + (bx1 / w) * (cx1 - cx0),
    cy0 + (by1 / h) * (cy1 - cy0),
  ]
  delete shape.bounds
  return shape
}

/**
 * The sampling itself, on raw pixels — no DOM, so it also runs in a worker
 * or a Node test. Units: x right, y UP (the picture's y is flipped), z
 * toward the viewer, all in working pixels.
 *
 * @param {Uint8ClampedArray|Uint8Array} rgba  straight RGBA, width × height × 4
 * @returns {{ points: Float32Array, normals: Float32Array, colors: Float32Array, bounds: number[] }}
 *   bounds: [x0, y0, x1, y1] of the points in picture pixels (y down)
 */
export function shapeFromPixels(rgba, width, height, count, options = {}) {
  const o = { ...IMAGE_DEFAULTS, ...options }
  const w = width
  const h = height
  const n = w * h

  // ── 1. What's opaque, and the picture's average hue ──
  const inside = new Uint8Array(n)
  const lum = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    lum[i] = luminance(rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255)
    inside[i] = rgba[i * 4 + 3] / 255 >= o.alphaMin ? 1 : 0
  }
  if (o.despeckle > 0) {
    const r = Math.round(o.despeckle)
    const near = boxBlur(Float32Array.from(inside), w, h, r) // share of opaque neighbours
    for (let i = 0; i < n; i++) if (inside[i] && near[i] < 0.3) inside[i] = 0
  }
  let x0 = w, x1 = -1, y0 = h, y1 = -1
  let opaque = 0
  const mean = [0, 0, 0]
  let meanWeight = 0
  for (let i = 0; i < n; i++) {
    if (!inside[i]) continue
    opaque++
    const x = i % w
    const y = (i - x) / w
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
    const a = rgba[i * 4 + 3] / 255
    mean[0] += (rgba[i * 4] / 255) * a
    mean[1] += (rgba[i * 4 + 1] / 255) * a
    mean[2] += (rgba[i * 4 + 2] / 255) * a
    meanWeight += a
  }
  if (!opaque) throw new Error(`[imageShape] no pixel is more opaque than alphaMin (${o.alphaMin}) — check crop / alphaMin`)

  // ── 2. Height field: the pillow… ──
  // A flat picture (depth 0 — the hero's launch scene) has no relief at all:
  // its height field stays 0 and none of this runs (the distance field and
  // the blurs are most of the work on a big picture).
  let bulge = new Float32Array(n)
  if (o.depth > 0) {
    // Distance to the nearest empty pixel, 0..1 (1 = the deepest point), then
    // shaped into a rounded profile.
    const dist = distanceField(inside, w, h, o.openBottom)
    let maxDist = 0
    for (let i = 0; i < n; i++) if (dist[i] > maxDist) maxDist = dist[i]
    const pillow = bulge
    for (let i = 0; i < n; i++) {
      if (!inside[i]) continue
      const d = dist[i] / maxDist
      const round = Math.sqrt(Math.max(0, 1 - (1 - d) * (1 - d))) // circular cross-section
      pillow[i] = d + (round - d) * o.inflate
    }
    if (o.smooth > 0) bulge = blur(pillow, w, h, o.smooth) // 0..1 (×zFront below)

    // …plus fine relief from the picture. Blurs only average opaque pixels
    // (empty ones don't drag the edges dark), and the relief fades out near
    // the outline so the silhouette stays clean.
    if (o.luma > 0) {
      const fine = maskedBlur(lum, inside, w, h, o.detail[0])
      const coarse = maskedBlur(lum, inside, w, h, o.detail[1])
      for (let i = 0; i < n; i++) {
        if (!inside[i]) continue
        const edgeFade = smoothstep(0, 0.3, dist[i] / maxDist)
        bulge[i] = Math.max(0, bulge[i] + o.luma * (fine[i] - coarse[i]) * edgeFade)
      }
    }
  }

  // A scene's depth instead (see IMAGE_DEFAULTS.scene): how solidly painted
  // the picture is round each pixel, 0 (a lone line) … 1 (a body) — one small blur.
  const scene = o.depth > 0 ? null : o.scene
  let solid = null
  if (scene) {
    const alpha = new Float32Array(n)
    for (let i = 0; i < n; i++) alpha[i] = inside[i] ? rgba[i * 4 + 3] / 255 : 0
    solid = boxBlur(alpha, w, h, Math.max(2, Math.round(w / 110)))
  }
  const sceneZ = (px, py, i) => {
    const groundAt = (v) => scene.ground * w * (Math.max(0, (v - scene.horizon) / (1 - scene.horizon)) - 0.35)
    const body = smoothstep(0.3, 0.62, solid[i])
    const base = groundAt(py / h) * (1 - body) + groundAt(scene.stand ?? scene.horizon) * body
    return base + (Math.random() - 0.5) * 2 * scene.volume * w * body
  }

  // The outline band (see IMAGE_DEFAULTS.outline): 1 right on the silhouette,
  // fading to 0 inside the body over about outlineWidth (one small blur).
  // The pictures are themselves made of scattered dots, so the outline is
  // found on the BODY: the opacity blurred wide and cut at a share of its
  // peak (a solid silhouette), then a thin band along that silhouette.
  let edge = null
  if (o.outline > 0) {
    const alpha = new Float32Array(n)
    for (let i = 0; i < n; i++) alpha[i] = rgba[i * 4 + 3] / 255
    const dense = boxBlur(alpha, w, h, Math.max(2, Math.round(w * o.outlineBody)))
    let peak = 0
    for (let i = 0; i < n; i++) if (dense[i] > peak) peak = dense[i]
    const body = new Float32Array(n)
    for (let i = 0; i < n; i++) body[i] = dense[i] > peak * o.outlineCut ? 1 : 0
    const soft = boxBlur(body, w, h, Math.max(1, Math.round(w * o.outlineWidth)))
    edge = new Float32Array(n)
    for (let i = 0; i < n; i++) if (inside[i]) edge[i] = smoothstep(0, 1, 1 - Math.abs(2 * soft[i] - 1))
  }

  // ── 3. Thickness (in pixels, like x and y) ──
  const thickness = o.depth * (x1 - x0 + 1)
  const backDepth = Math.max(0, o.backDepth)
  const zFront = thickness / (1 + backDepth) // front bulge at the deepest point
  const zBack = zFront * backDepth // back bulge

  // ── 4. Slopes (for normals) + sampling weights ──
  // gx / gy = how fast the bulge changes per pixel (picture axes, y down).
  const gx = new Float32Array(n)
  const gy = new Float32Array(n)
  const pixels = new Uint32Array(opaque) // index of each opaque pixel…
  const cdf = new Float64Array(opaque) // …and the running total of weights (to pick by weight)
  let total = 0
  let k = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!inside[i]) continue
      const sx = (bulge[y * w + Math.min(x + 1, w - 1)] - bulge[y * w + Math.max(x - 1, 0)]) * 0.5
      const sy = (bulge[Math.min(y + 1, h - 1) * w + x] - bulge[Math.max(y - 1, 0) * w + x]) * 0.5
      gx[i] = sx
      gy[i] = sy
      // Steep parts (the rounded rim) hold more surface per pixel: give
      // them up to 3× the particles (× rim), so the outline reads solid.
      const stretch = Math.min(Math.sqrt(1 + (zFront * sx) ** 2 + (zFront * sy) ** 2), 3)
      const alpha = rgba[i * 4 + 3] / 255
      total += alpha ** o.alphaPower * stretch ** o.rim * (edge ? 1 + o.outline * edge[i] : 1)
      pixels[k] = i
      cdf[k] = total
      k++
    }
  }

  // ── 5. Colour grading (the picture's own colours, tuned for dots on black) ──
  const meanLum = luminance(mean[0], mean[1], mean[2]) / meanWeight
  const tint = meanLum > 1e-3 ? mean.map((c) => c / meanWeight / meanLum) : [1, 1, 1] // average hue at luminance 1
  const grade = makeGrader(o, tint)

  // ── 6. Place the particles ──
  // Each particle independently picks a pixel by weight, so the particle
  // ORDER is random — important: size, timing and visibility belong to the
  // particle index (aRandom / aRank / aSize), not to a place on the shape.
  const points = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity
  for (let p = 0; p < count; p++) {
    const i = pixels[pick(cdf, Math.random() * total)]
    const px = i % w
    const py = (i - px) / w
    // anywhere inside the pixel (no grid pattern)
    const x = px + Math.random()
    const y = py + Math.random()
    const hh = bilinear(bulge, w, h, x - 0.5, y - 0.5)
    const back = Math.random() < o.backShare
    const z = scene ? sceneZ(x, y, i) : back ? -hh * zBack : hh * zFront
    const j = p * 3
    points[j] = x
    points[j + 1] = -y // the picture's y points down
    points[j + 2] = z
    // Surface direction: tilted by the slope, facing +z (front) or −z (back).
    // (y flips sign with the picture's axis.)
    const s = back ? zBack : zFront
    const nx = -s * gx[i]
    const ny = s * gy[i]
    const nz = back ? -1 : 1
    const len = Math.hypot(nx, ny, nz)
    normals[j] = nx / len
    normals[j + 1] = ny / len
    normals[j + 2] = nz / len
    grade(rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255, colors, j)
    if (x < bx0) bx0 = x
    if (x > bx1) bx1 = x
    if (y < by0) by0 = y
    if (y > by1) by1 = y
  }
  return { points, normals, colors, bounds: [bx0, by0, bx1, by1] }
}

// ─────────────────────────────────────────────────────────────
//  Helpers
// ─────────────────────────────────────────────────────────────

/** Same luminance weights the particle shader uses for its saturation step. */
function luminance(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b
}

function smoothstep(a, b, x) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}

/** Sanitise a crop: fractions inside 0..1, at least a sliver wide and tall. */
function cropRect(crop) {
  const c = Array.isArray(crop) && crop.length === 4 ? crop : [0, 0, 1, 1]
  const f = (v) => Math.min(Math.max(Number(v) || 0, 0), 1)
  const x0 = f(c[0])
  const y0 = f(c[1])
  const x1 = Math.max(f(c[2]), x0 + 0.01)
  const y1 = Math.max(f(c[3]), y0 + 0.01)
  return [x0, y0, Math.min(x1, 1), Math.min(y1, 1)]
}

/**
 * Decode image bytes. createImageBitmap decodes off the main thread; older
 * browsers (or ones that fail to decode it that way) fall back to an <img>.
 * (No premultiplyAlpha option: the bitmap only goes into a 2D canvas, which
 * stores premultiplied pixels anyway and hands them back straight from
 * getImageData — 'none' would only add a conversion, and some browsers
 * have had bugs drawing un-premultiplied bitmaps.)
 */
async function decodeImage(buffer) {
  const blob = new Blob([buffer], { type: sniffType(buffer) })
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob)
    } catch {
      // fall through to <img>
    }
  }
  const img = new Image()
  img.src = URL.createObjectURL(blob)
  try {
    await img.decode()
  } finally {
    URL.revokeObjectURL(img.src)
  }
  return img
}

/** The image type from the file's first bytes (servers don't always say). */
function sniffType(buffer) {
  const b = new Uint8Array(buffer, 0, Math.min(12, buffer.byteLength))
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg'
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp' // RIFF....WEBP
  return ''
}

/**
 * Distance (in pixels) from every opaque pixel to the nearest empty one —
 * a two-pass "chamfer" transform (steps of 1 straight, √2 diagonal), within
 * a few % of the true distance and fast. Beyond the picture's edge counts as
 * empty, except below the bottom edge when `openBottom` is set.
 */
function distanceField(inside, w, h, openBottom) {
  const d = new Float32Array(w * h)
  const far = w + h // more than any real distance
  for (let i = 0; i < d.length; i++) d[i] = inside[i] ? far : 0
  const below = openBottom ? far : 0
  const D = Math.SQRT2
  // pass 1: top-left → bottom-right (neighbours left + above)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!d[i]) continue
      let v = Math.min(d[i], (x > 0 ? d[i - 1] : 0) + 1)
      if (y > 0) {
        v = Math.min(v, d[i - w] + 1, (x > 0 ? d[i - w - 1] : 0) + D, (x < w - 1 ? d[i - w + 1] : 0) + D)
      } else {
        v = Math.min(v, 1) // the top edge borders empty space
      }
      d[i] = v
    }
  }
  // pass 2: bottom-right → top-left (neighbours right + below)
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x
      if (!d[i]) continue
      let v = Math.min(d[i], (x < w - 1 ? d[i + 1] : 0) + 1)
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + 1, (x < w - 1 ? d[i + w + 1] : 0) + D, (x > 0 ? d[i + w - 1] : 0) + D)
      } else {
        v = Math.min(v, below + 1)
      }
      d[i] = v
    }
  }
  return d
}

/** One box-blur pass (horizontal, then vertical), edges clamped. O(pixels) for any radius. */
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  const norm = 1 / (2 * r + 1)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let k = -r; k <= r; k++) sum += src[row + Math.min(Math.max(k, 0), w - 1)]
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum * norm
      sum += src[row + Math.min(x + r + 1, w - 1)] - src[row + Math.max(x - r, 0)]
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    for (let k = -r; k <= r; k++) sum += tmp[Math.min(Math.max(k, 0), h - 1) * w + x]
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum * norm
      sum += tmp[Math.min(y + r + 1, h - 1) * w + x] - tmp[Math.max(y - r, 0) * w + x]
    }
  }
  return out
}

/** Two box passes ≈ a smooth (tent-shaped) blur — no visible steps in the normals. */
function blur(src, w, h, radius) {
  const r = Math.round(radius)
  if (r < 1) return src.slice()
  return boxBlur(boxBlur(src, w, h, r), w, h, r)
}

/** Blur that only averages opaque pixels (empty ones don't count at all). */
function maskedBlur(values, inside, w, h, radius) {
  const weighted = new Float32Array(w * h)
  const mask = new Float32Array(w * h)
  for (let i = 0; i < weighted.length; i++) {
    if (!inside[i]) continue
    weighted[i] = values[i]
    mask[i] = 1
  }
  const a = blur(weighted, w, h, radius)
  const m = blur(mask, w, h, radius)
  for (let i = 0; i < a.length; i++) a[i] = m[i] > 1e-4 ? a[i] / m[i] : 0
  return a
}

/** Field value between pixel centres (x, y in pixel-centre coordinates). */
function bilinear(f, w, h, x, y) {
  const cx = Math.min(Math.max(x, 0), w - 1)
  const cy = Math.min(Math.max(y, 0), h - 1)
  const x0 = Math.floor(cx)
  const y0 = Math.floor(cy)
  const x1 = Math.min(x0 + 1, w - 1)
  const y1 = Math.min(y0 + 1, h - 1)
  const tx = cx - x0
  const ty = cy - y0
  const top = f[y0 * w + x0] + (f[y0 * w + x1] - f[y0 * w + x0]) * tx
  const bottom = f[y1 * w + x0] + (f[y1 * w + x1] - f[y1 * w + x0]) * tx
  return top + (bottom - top) * ty
}

/** First index whose running total exceeds r (binary search). */
function pick(cdf, r) {
  let lo = 0
  let hi = cdf.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cdf[mid] > r) hi = mid
    else lo = mid + 1
  }
  return lo
}

/**
 * Colour grading for one pixel → out[k..k+2] (sRGB 0..1):
 * saturation → boost → lift the darks (toward the average hue) → roll off
 * the highlights (keeping the hue) → clamp.
 */
function makeGrader(o, tint) {
  const knee = Math.min(o.highlight, o.maxBrightness - 1e-3)
  const room = o.maxBrightness - knee
  return (r, g, b, out, k) => {
    let l = luminance(r, g, b)
    r = Math.max(0, (l + (r - l) * o.saturation) * o.colorBoost)
    g = Math.max(0, (l + (g - l) * o.saturation) * o.colorBoost)
    b = Math.max(0, (l + (b - l) * o.saturation) * o.colorBoost)
    l = luminance(r, g, b)
    if (l < o.minBrightness) {
      const lift = o.minBrightness - l
      r += lift * tint[0]
      g += lift * tint[1]
      b += lift * tint[2]
      l = o.minBrightness
    }
    if (l > knee) {
      // soft shoulder: approaches maxBrightness but never reaches it
      const rolled = knee + room * (1 - Math.exp(-(l - knee) / room))
      const s = rolled / l
      r *= s
      g *= s
      b *= s
    }
    out[k] = Math.min(r, 1)
    out[k + 1] = Math.min(g, 1)
    out[k + 2] = Math.min(b, 1)
  }
}
