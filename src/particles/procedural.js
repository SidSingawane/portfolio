import * as THREE from 'three'

/**
 * Procedural stand-ins used when a .glb file is missing.
 * Each builder returns a list of parts: { geometry, share } where `share`
 * is the fraction of particles that part receives (shares add up to 1).
 * Geometries are already positioned — sizes are normalised later anyway.
 * (One exception, duneField, places its dots itself and returns the shape.)
 */

const place = (geometry, { position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1] } = {}) => {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  )
  return geometry.applyMatrix4(m)
}

/** Sphere + two flattened tori = a ringed planet (tilt comes from the layout). */
function ringPlanet() {
  return [
    { geometry: new THREE.SphereGeometry(1, 64, 48), share: 0.5 },
    {
      // wide main ring: a torus squashed flat, lying in the XZ plane
      geometry: place(new THREE.TorusGeometry(1.95, 0.42, 6, 160), {
        rotation: [Math.PI / 2, 0, 0],
        scale: [1, 1, 0.06],
      }),
      share: 0.36,
    },
    {
      // thin outer ring
      geometry: place(new THREE.TorusGeometry(2.62, 0.1, 4, 160), {
        rotation: [Math.PI / 2, 0, 0],
        scale: [1, 1, 0.06],
      }),
      share: 0.14,
    },
  ]
}

/** A plain sphere, with a few thin latitude bands for some surface detail. */
function planet() {
  const parts = [{ geometry: new THREE.SphereGeometry(1, 96, 64), share: 0.82 }]
  const bands = [-0.45, 0.15, 0.55]
  bands.forEach((y) => {
    const r = Math.sqrt(1 - y * y) * 1.005
    parts.push({
      geometry: place(new THREE.TorusGeometry(r, 0.012, 4, 160), {
        position: [0, y, 0],
        rotation: [Math.PI / 2, 0, 0],
      }),
      share: 0.06,
    })
  })
  return parts
}

/** Grouped boxes: body, two segmented solar wings, struts, dish + antenna. */
function satellite() {
  const parts = [
    { geometry: new THREE.BoxGeometry(0.9, 1.1, 0.9), share: 0.2 },
    // gold-foil "band" around the body
    { geometry: new THREE.BoxGeometry(0.96, 0.18, 0.96), share: 0.05 },
  ]

  // Solar wings: 3 cells per side with small gaps so the cells read
  const cellW = 0.62
  const gap = 0.06
  for (const side of [-1, 1]) {
    for (let c = 0; c < 3; c++) {
      const x = side * (0.75 + cellW / 2 + c * (cellW + gap))
      parts.push({
        geometry: place(new THREE.BoxGeometry(cellW, 0.03, 0.8), { position: [x, 0, 0] }),
        share: 0.08,
      })
    }
    // strut connecting body to wing
    parts.push({
      geometry: place(new THREE.BoxGeometry(0.32, 0.05, 0.05), { position: [side * 0.6, 0, 0] }),
      share: 0.01,
    })
  }

  // Dish (open cone) + antenna on top
  parts.push({
    geometry: place(new THREE.ConeGeometry(0.42, 0.22, 40, 1, true), {
      position: [0, 0.82, 0],
      rotation: [Math.PI, 0, 0],
    }),
    share: 0.06,
  })
  parts.push({
    geometry: place(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 6), { position: [0, 1.0, 0] }),
    share: 0.01,
  })
  parts.push({
    geometry: place(new THREE.SphereGeometry(0.05, 10, 8), { position: [0, 1.26, 0] }),
    share: 0.01,
  })
  // normalise shares to 1
  const total = parts.reduce((s, p) => s + p.share, 0)
  parts.forEach((p) => (p.share /= total))
  return parts
}

/** Stacked capsules + spheres: helmet, torso, backpack, arms (one waving), legs. */
function astronaut() {
  const parts = [
    // helmet + visor bulge
    { geometry: place(new THREE.SphereGeometry(0.46, 40, 28), { position: [0, 1.42, 0] }), share: 0.14 },
    {
      geometry: place(new THREE.SphereGeometry(0.34, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2), {
        position: [0, 1.42, 0.16],
        rotation: [Math.PI / 2, 0, 0],
        scale: [1, 0.8, 0.9],
      }),
      share: 0.05,
    },
    // torso
    { geometry: place(new THREE.CapsuleGeometry(0.42, 0.5, 8, 24), { position: [0, 0.62, 0] }), share: 0.22 },
    // backpack
    { geometry: place(new THREE.BoxGeometry(0.66, 0.8, 0.3), { position: [0, 0.72, -0.42] }), share: 0.1 },
    // chest panel
    { geometry: place(new THREE.BoxGeometry(0.34, 0.2, 0.06), { position: [0, 0.72, 0.42] }), share: 0.02 },
    // left arm hanging, right arm raised (a little wave)
    {
      geometry: place(new THREE.CapsuleGeometry(0.13, 0.62, 6, 16), {
        position: [-0.62, 0.55, 0],
        rotation: [0, 0, -0.25],
      }),
      share: 0.07,
    },
    {
      geometry: place(new THREE.CapsuleGeometry(0.13, 0.62, 6, 16), {
        position: [0.7, 1.1, 0.05],
        rotation: [0, 0, 2.4],
      }),
      share: 0.07,
    },
    // gloves
    { geometry: place(new THREE.SphereGeometry(0.15, 16, 12), { position: [-0.74, 0.1, 0] }), share: 0.025 },
    { geometry: place(new THREE.SphereGeometry(0.15, 16, 12), { position: [0.98, 1.48, 0.05] }), share: 0.025 },
    // legs
    {
      geometry: place(new THREE.CapsuleGeometry(0.17, 0.7, 6, 16), { position: [-0.22, -0.42, 0], rotation: [0.1, 0, 0.05] }),
      share: 0.1,
    },
    {
      geometry: place(new THREE.CapsuleGeometry(0.17, 0.7, 6, 16), { position: [0.24, -0.38, 0.05], rotation: [-0.2, 0, -0.06] }),
      share: 0.1,
    },
    // boots
    { geometry: place(new THREE.BoxGeometry(0.3, 0.18, 0.42), { position: [-0.24, -0.95, 0.08] }), share: 0.025 },
    { geometry: place(new THREE.BoxGeometry(0.3, 0.18, 0.42), { position: [0.27, -0.92, 0.0] }), share: 0.025 },
  ]
  const total = parts.reduce((s, p) => s + p.share, 0)
  parts.forEach((p) => (p.share /= total))
  return parts
}

/** Logo stand-in (only until the tiny SVG arrives): a thin slab of the logo's proportions. */
function logo() {
  return [{ geometry: new THREE.BoxGeometry(2.5, 1.35, 0.25, 1, 1, 1), share: 1 }]
}

/*
 * ─────────────────────────────────────────────────────────────
 *  OCEAN DESCENT — the home page's story, top to bottom:
 *  iceberg (hero) → waterSurface → bubbles → submergedBerg → sonarRings
 *  → duneField (contact). The hero and the contact scene are pictures
 *  (config.models.launch / handshake); the iceberg and the dune field only
 *  stand in for them while they load.
 *
 *  Every shape below is built from a fixed seed, so it comes out exactly
 *  the same on every load (only the particles' spots on the surface are
 *  re-picked at random, like every other model). Flat shapes (the water,
 *  the sonar rings) lie in the XZ plane: the section layout's `rx` tilts
 *  them toward the camera, and `spin` turns them about their own up axis.
 * ─────────────────────────────────────────────────────────────
 */

/** Small seeded random generator (mulberry32): same seed → same numbers. */
function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Smooth 3D value noise from a seed: random values on a grid, blended with a
 * soft curve. fbm() stacks a few octaves for natural, craggy detail. It is a
 * pure function of position, so two triangles sharing a corner always move
 * that corner the same way (no cracks open up in the surface).
 */
function makeNoise(seed) {
  const hash = (x, y, z) => {
    let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ seed
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295
  }
  const fade = (t) => t * t * (3 - 2 * t)
  const mix = (a, b, t) => a + (b - a) * t
  const noise = (x, y, z) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const zi = Math.floor(z)
    const u = fade(x - xi)
    const v = fade(y - yi)
    const w = fade(z - zi)
    const c = (dx, dy, dz) => hash(xi + dx, yi + dy, zi + dz)
    const near = mix(mix(c(0, 0, 0), c(1, 0, 0), u), mix(c(0, 1, 0), c(1, 1, 0), u), v)
    const far = mix(mix(c(0, 0, 1), c(1, 0, 1), u), mix(c(0, 1, 1), c(1, 1, 1), u), v)
    return mix(near, far, w) * 2 - 1 // -1 … 1
  }
  const fbm = (x, y, z, octaves = 3) => {
    let sum = 0
    let amp = 0.5
    let norm = 0
    let f = 1
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * f, y * f, z * f)
      norm += amp
      amp *= 0.5
      f *= 2.03
    }
    return sum / norm
  }
  return { noise, fbm }
}

/** Piecewise-straight lookup in a [[x, y], …] table (sorted by x). */
function lerpTable(table, x) {
  if (x <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i]
    if (x <= x1) {
      const [x0, y0] = table[i - 1]
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
  }
  return table[table.length - 1][1]
}

/** Boxy footprint with rounded corners (a "superellipse"): direction for angle t. */
const superellipse = (t) => {
  const c = Math.cos(t)
  const s = Math.sin(t)
  return [Math.sign(c) * Math.sqrt(Math.abs(c)), Math.sign(s) * Math.sqrt(Math.abs(s))]
}

/**
 * A surface stitched from a (cols × rows) grid of points. `at(u, v, out, i, j)`
 * places each point (u, v run 0 … 1; i, j are the grid indices). Domes, lofted
 * bodies and water sheets below are all made this way.
 */
function gridSurface(cols, rows, at) {
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3)
  const v3 = new THREE.Vector3()
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      at(i / cols, j / rows, v3, i, j)
      v3.toArray(positions, (j * (cols + 1) + i) * 3)
    }
  }
  const index = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i
      const b = a + 1
      const c = a + cols + 1
      const d = c + 1
      index.push(a, c, b, b, c, d)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(index)
  return geometry
}

const _ta = new THREE.Vector3()
const _tb = new THREE.Vector3()
const _tc = new THREE.Vector3()
const _tn = new THREE.Vector3()
const _tm = new THREE.Vector3()
const _ti = new THREE.Vector3()

/**
 * Make every triangle face OUTWARD (away from `inside`: a point [x, y, z], or
 * a function (centre) → [x, y, z] for long bodies). The shader lights each
 * dot by its normal, so an inward face would come out dark on the lit side.
 */
function orient(geometry, inside) {
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  const n = index ? index.count : pos.count
  const vertex = (k) => (index ? index.getX(k) : k)
  for (let k = 0; k < n; k += 3) {
    _ta.fromBufferAttribute(pos, vertex(k))
    _tb.fromBufferAttribute(pos, vertex(k + 1))
    _tc.fromBufferAttribute(pos, vertex(k + 2))
    // same winding rule three uses for its normals: (c − b) × (a − b)
    _tn.subVectors(_tc, _tb).cross(_tm.subVectors(_ta, _tb))
    _tm.addVectors(_ta, _tb).add(_tc).multiplyScalar(1 / 3)
    _ti.fromArray(typeof inside === 'function' ? inside(_tm) : inside)
    if (_tn.dot(_tm.sub(_ti)) >= 0) continue
    // facing in: swap two corners to flip it
    if (index) {
      const b = index.getX(k + 1)
      index.setX(k + 1, index.getX(k + 2))
      index.setX(k + 2, b)
    } else {
      pos.setXYZ(k + 1, _tc.x, _tc.y, _tc.z)
      pos.setXYZ(k + 2, _tb.x, _tb.y, _tb.z)
    }
  }
  return geometry
}

/**
 * Cut-ice look: every triangle gets its own flat normal (no smoothing), so
 * the lighting shows crisp facets instead of a soft blob.
 */
function facet(geometry, inside) {
  orient(geometry, inside)
  const flat = geometry.index ? geometry.toNonIndexed() : geometry
  if (flat !== geometry) geometry.dispose()
  flat.deleteAttribute('normal')
  flat.computeVertexNormals() // non-indexed → one normal per triangle
  return flat
}

/** Smooth version (water): normals averaged across shared corners. */
function smooth(geometry, inside) {
  orient(geometry, inside)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Split a geometry's triangles into buckets by `bucketOf(centre) → 0 … n-1`
 * (e.g. rings of a water sheet, depth bands of a berg), so each bucket can get
 * its own particle density. Normals are carried along.
 */
function splitTriangles(geometry, n, bucketOf) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  if (!g.getAttribute('normal')) g.computeVertexNormals()
  const pos = g.getAttribute('position')
  const nrm = g.getAttribute('normal')
  const buckets = Array.from({ length: n }, () => [[], []])
  for (let k = 0; k < pos.count; k += 3) {
    _tm.set(0, 0, 0)
    for (let j = 0; j < 3; j++) _tm.add(_ta.fromBufferAttribute(pos, k + j))
    _tm.multiplyScalar(1 / 3)
    const bucket = buckets[Math.max(0, Math.min(n - 1, bucketOf(_tm)))]
    for (let j = 0; j < 3; j++) {
      bucket[0].push(pos.getX(k + j), pos.getY(k + j), pos.getZ(k + j))
      bucket[1].push(nrm.getX(k + j), nrm.getY(k + j), nrm.getZ(k + j))
    }
  }
  if (g !== geometry) g.dispose()
  geometry.dispose()
  return buckets.map(([p, q]) => {
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    out.setAttribute('normal', new THREE.Float32BufferAttribute(q, 3))
    return out
  })
}

/** Total surface area of a geometry (sum of its triangles). */
function surfaceArea(geometry) {
  const pos = geometry.getAttribute('position')
  const index = geometry.index
  const n = index ? index.count : pos.count
  let area = 0
  for (let k = 0; k < n; k += 3) {
    _ta.fromBufferAttribute(pos, index ? index.getX(k) : k)
    _tb.fromBufferAttribute(pos, index ? index.getX(k + 1) : k + 1)
    _tc.fromBufferAttribute(pos, index ? index.getX(k + 2) : k + 2)
    area += _tn.subVectors(_tc, _tb).cross(_tm.subVectors(_ta, _tb)).length() / 2
  }
  return area
}

/**
 * Give a group of parts `total` of the particles, split by area × `density`
 * (density 1 = the group's normal dot spacing, 0.3 = a third as many dots per
 * square unit). This is how a sheet fades out toward its edges.
 */
function byDensity(parts, total) {
  const weights = parts.map((p) => surfaceArea(p.geometry) * (p.density ?? 1))
  const sum = weights.reduce((s, w) => s + w, 0) || 1
  return parts.map((p, i) => ({ geometry: p.geometry, share: (total * weights[i]) / sum }))
}

/** Scale shares so they add up to exactly 1. */
function normalise(parts) {
  const total = parts.reduce((s, p) => s + p.share, 0)
  parts.forEach((p) => (p.share /= total))
  return parts
}

/**
 * Shattered-ice look: the triangles are dealt at random (seeded) into a few
 * "panes", each with its own dot density, so neighbouring facets read as
 * brighter and darker planes — like light catching cut ice. Optional
 * `layers` ({ of(centre) → band, densities }) multiplies in a second density,
 * e.g. thinning the dots with depth. Returns parts sharing `total`.
 */
function shatter(geometry, seed, total, layers = null) {
  const rand = seeded(seed)
  const panes = [1, 0.66, 0.4]
  const bands = layers ? layers.densities : [1]
  // splitTriangles visits every triangle once, in order → same panes every load
  const parts = splitTriangles(geometry, panes.length * bands.length, (m) => {
    const band = layers ? layers.of(m) : 0
    return band * panes.length + Math.floor(rand() * panes.length)
  })
  return byDensity(
    parts.map((part, i) => ({ geometry: part, density: bands[Math.floor(i / panes.length)] * panes[i % panes.length] })),
    total,
  )
}

/**
 * The crisp edges of a faceted surface: wherever the two faces meeting at an
 * edge turn by more than `angle` degrees, a hair-thin ribbon is laid along
 * it (facing the same way as the two faces), so the dots draw the ice's
 * ridges and cracks as fine bright lines. `geometry` must be facet()ed;
 * `keep(middle)` can leave out an area (e.g. where many faces meet at a point).
 */
function creases(geometry, angle = 24, width = 0.006, keep = null) {
  const pos = geometry.getAttribute('position')
  const nrm = geometry.getAttribute('normal')
  const key = (k) => `${Math.round(pos.getX(k) * 1e4)},${Math.round(pos.getY(k) * 1e4)},${Math.round(pos.getZ(k) * 1e4)}`
  const edges = new Map()
  for (let k = 0; k < pos.count; k += 3) {
    for (let e = 0; e < 3; e++) {
      const i = k + e
      const j = k + ((e + 1) % 3)
      const ki = key(i)
      const kj = key(j)
      if (ki === kj) continue // collapsed corner
      const id = ki < kj ? `${ki}|${kj}` : `${kj}|${ki}`
      const list = edges.get(id)
      const entry = { i, j, face: k }
      if (list) list.push(entry)
      else edges.set(id, [entry])
    }
  }
  const limit = Math.cos((angle * Math.PI) / 180)
  const points = []
  const normals = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const n1 = new THREE.Vector3()
  const n2 = new THREE.Vector3()
  const side = new THREE.Vector3()
  for (const list of edges.values()) {
    if (list.length !== 2) continue // an open rim (e.g. the waterline), not a ridge
    n1.fromBufferAttribute(nrm, list[0].face)
    n2.fromBufferAttribute(nrm, list[1].face)
    if (n1.dot(n2) > limit) continue // nearly flat here: no visible edge
    n1.add(n2).normalize()
    a.fromBufferAttribute(pos, list[0].i)
    b.fromBufferAttribute(pos, list[0].j)
    if (keep && !keep(side.addVectors(a, b).multiplyScalar(0.5))) continue
    side.subVectors(b, a).cross(n1).setLength(width)
    // two triangles: a ribbon 2 × width wide, lying flat across the ridge
    for (const p of [[a, -1], [b, -1], [b, 1], [a, -1], [b, 1], [a, 1]]) {
      points.push(p[0].x + side.x * p[1], p[0].y + side.y * p[1], p[0].z + side.z * p[1])
      normals.push(n1.x, n1.y, n1.z)
    }
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  return out
}

/** A thin tube along a closed curve; `at(t, out)` gives the point for t = 0 … 1. */
function loopTube(at, { radius = 0.012, segments = 160, sides = 5 } = {}) {
  const curve = new THREE.Curve()
  curve.getPoint = (t, out = new THREE.Vector3()) => at(t % 1, out)
  return new THREE.TubeGeometry(curve, segments, radius, sides, true)
}

// Ring radii of a dome's grid (0 = middle of the footprint, 1 = its edge):
// packed toward the edge, where the cliff walls need the detail.
const DOME_RINGS = [0, 0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56, 0.63, 0.7, 0.76, 0.81, 0.86, 0.9, 0.93, 0.96, 0.985, 1]

/**
 * A craggy ice mass standing on the waterline (y = 0): a dome over a boxy
 * footprint (`width` × `depth`) whose ridge follows `profile` — the height
 * along x, from the left end (-1) to the right end (+1) — with steep cliffs
 * all the way round. Noise adds lumps on top and vertical flutes down the
 * walls (stretched up the wall, tight along it), then the faces are left flat
 * so the light picks out facets like cut ice.
 */
function iceDome({ width, depth, height, profile, seed, cols = 96, crag = 1 }) {
  const { fbm } = makeNoise(seed)
  const a = width / 2
  const b = depth / 2
  // top stays at full height until 86% of the way out, then drops as a cliff
  // (the profile itself already holds the ledges and steps along the ridge)
  const cliff = (r) => (r < 0.86 ? 1 : Math.pow(Math.cos(((r - 0.86) / 0.14) * Math.PI * 0.5), 0.45))
  const geometry = gridSurface(cols, DOME_RINGS.length - 1, (u, _v, out, _i, j) => {
    const r = DOME_RINGS[j]
    const [cx, cz] = superellipse(u * Math.PI * 2)
    let x = a * r * cx
    let z = b * r * cz
    const k = cliff(r)
    // ridge line from the profile, sloping a little toward the front and back
    let y = height * lerpTable(profile, x / a) * (1 - 0.3 * (z / b) ** 2) * k
    // lumpy top: knobs and dips, wider than they are deep (wind-cut ice)
    y *= 1 + 0.32 * crag * fbm(x * 1.9 + 3.1, 0.5, z * 2.6)
    // fluted cliffs: pushed in and out — slow up the wall, fast along it
    const push = height * crag * (0.05 + 0.17 * (1 - k))
    const fx = fbm(x * 4.2, y * 0.8, z * 4.2 + 7.3)
    const fz = fbm(x * 4.2 + 11.7, y * 0.8, z * 4.2)
    x += push * fx
    z += push * fz
    out.set(x, Math.max(y, 0), z)
  })
  return facet(geometry, [0, -height * 0.6, 0])
}

/**
 * A flat ring of "water" hugging a footprint at y = 0, from `from` to `to`
 * (world units beyond the edge `edge(angle) → [x, z]`, stretched `zStretch`×
 * front-to-back), as an inner and an outer band so it fades away from the ice.
 */
function waterCollar({ edge, from, to, zStretch = 1.5, cols = 72, seed }) {
  const { fbm } = makeNoise(seed)
  const band = (e0, e1) =>
    smooth(
      gridSurface(cols, 3, (u, v, out) => {
        const [ex, ez] = edge(u * Math.PI * 2)
        const len = Math.hypot(ex, ez) || 1
        const e = e0 + (e1 - e0) * v
        const x = ex + (ex / len) * e
        const z = ez + (ez / len) * e * zStretch
        out.set(x, 0.006 * fbm(x * 4, 0, z * 4), z)
      }),
      (m) => [m.x, -10, m.z], // faces up
    )
  const mid = from + (to - from) * 0.35
  return [
    { geometry: band(from, mid), density: 1 },
    { geometry: band(mid, to), density: 0.35 },
  ]
}

/**
 * The hero iceberg's ridge line, read off /assets/iceberg-dark.webp (its
 * above-water part spans 865 × 237 px). Each entry is [x, height]: x runs
 * across the berg from -1 (left end) to 1 (right end), height is a share of
 * the tallest peak. Low ledge far left, a cliff up to the left peak, a dip in
 * the middle, the right peak, then the lower shelf on the right.
 */
const HERO_PROFILE = [
  [-1, 0.04], [-0.96, 0.15], [-0.91, 0.24], [-0.86, 0.19], [-0.82, 0.31], [-0.79, 0.58], [-0.76, 0.72],
  [-0.68, 0.75], [-0.63, 0.93], [-0.57, 0.97], [-0.49, 0.95], [-0.4, 1], [-0.3, 0.96], [-0.2, 0.9],
  [-0.05, 0.86], [0.06, 0.79], [0.12, 0.88], [0.24, 0.93], [0.35, 0.92], [0.45, 0.86], [0.52, 0.79],
  [0.57, 0.66], [0.66, 0.63], [0.76, 0.57], [0.84, 0.46], [0.87, 0.27], [0.9, 0.17], [0.97, 0.11], [1, 0.03],
]

/**
 * 'iceberg' — HERO stand-in while the real iceberg image loads (or if it
 * fails): the above-water part of the berg, seen from the front. A wide,
 * faceted mass (≈ 3.2 : 1) on a flat waterline, matching the photo's
 * silhouette, plus a faint collar of water round its base and two small
 * floating chunks. Deep enough (≈ 0.4 of its width) to stay solid when the
 * camera swings 18° with the mouse.
 */
function iceberg() {
  const width = 3.6
  const depth = 1.45
  const height = 1.12
  const body = iceDome({ width, depth, height, profile: HERO_PROFILE, seed: 11 })
  const edge = (t) => {
    const [cx, cz] = superellipse(t)
    return [(width / 2) * cx, (depth / 2) * cz]
  }
  // (kept narrow at the ends so it barely widens the shape; it spreads front-to-back)
  const water = byDensity(waterCollar({ edge, from: 0.03, to: 0.17, zStretch: 2.8, seed: 12 }), 0.08)
  // two floating chunks at the foot of the berg (the photo has a few)
  const { fbm } = makeNoise(13)
  const chunk = (x, z, size, squash) => {
    const g = new THREE.IcosahedronGeometry(size, 1)
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      _ta.fromBufferAttribute(pos, i)
      _ta.multiplyScalar(1 + 0.35 * fbm(_ta.x * 9 + x, _ta.y * 9, _ta.z * 9))
      pos.setXYZ(i, x + _ta.x * 1.4, Math.max(_ta.y * squash, -0.01), z + _ta.z)
    }
    return facet(g, [x, 0, z])
  }
  return normalise([
    { geometry: chunk(-1.86, 0.5, 0.11, 0.7), share: 0.012 },
    { geometry: chunk(1.8, 0.55, 0.08, 0.8), share: 0.008 },
    ...water,
    { geometry: creases(body, 40), share: 0.14 }, // the sharpest ridges and cracks only
    ...shatter(body, 14, 0.76),
  ].sort((p, q) => p.share - q.share)) // biggest part last: it takes the rounding remainder
}

/**
 * 'waterSurface' — "Above the surface" (Featured work): a broad sheet of sea
 * with a gentle rolling swell, made to sit as a faint, wide backdrop. It
 * lies flat (XZ); tilt it toward the camera with the layout's rx (≈ 0.35) so
 * the swell's crests read as soft bright bands. Dots thin out toward the rim
 * so the sheet has no hard edge, and a jagged collar + two ripples mark the
 * spot in the middle where the berg pierces the water.
 */
function waterSurface() {
  const a = 2.2 // half width
  const b = 1.2 // half depth (front to back)
  const hole = 0.09 // the berg's hole in the middle (share of the radius)
  const { fbm } = makeNoise(23)
  // long, slow swell rolling toward the viewer + two smaller cross-swells
  const swell = (x, z) =>
    0.05 * Math.sin(z * 5.2 + x * 0.6 + 0.6) +
    0.032 * Math.sin(z * 10.5 - x * 1.3 + 2.1) +
    0.02 * Math.sin(z * 15 + x * 2.6 + 4.2) +
    0.018 * Math.sin(x * 3.6 + z * 1.4 + 1.3) +
    0.012 * fbm(x * 2.4, 0.3, z * 2.4)
  const sheet = smooth(
    gridSurface(120, 36, (u, v, out) => {
      const t = u * Math.PI * 2
      const r = hole + (1 - hole) * v
      const x = a * r * Math.cos(t)
      const z = b * r * Math.sin(t)
      out.set(x, swell(x, z), z)
    }),
    (m) => [m.x, -10, m.z], // every face looks up
  )
  // rings of the sheet, from the middle out: full density → nearly none
  const edges = [0.38, 0.6, 0.78, 0.9]
  const densities = [1, 0.75, 0.48, 0.24, 0.08]
  const bands = splitTriangles(sheet, densities.length, (m) => {
    const r = Math.hypot(m.x / a, m.z / b)
    const k = edges.findIndex((e) => r < e)
    return k === -1 ? edges.length : k
  })
  const water = byDensity(
    bands.map((geometry, i) => ({ geometry, density: densities[i] })),
    0.88,
  )
  // where the berg pierces the surface: a jagged collar riding the swell…
  const collar = loopTube(
    (t, out) => {
      const th = t * Math.PI * 2
      const r = hole * (1 + 0.22 * fbm(Math.cos(th) * 2.2, 1.7, Math.sin(th) * 2.2))
      const x = a * r * Math.cos(th)
      const z = b * r * Math.sin(th) * 1.25
      return out.set(x, swell(x, z) + 0.01, z)
    },
    { radius: 0.022, segments: 120 },
  )
  // …and two soft ripples spreading out from it
  const ripple = (r) =>
    loopTube((t, out) => {
      const th = t * Math.PI * 2
      const x = a * r * Math.cos(th)
      const z = b * r * Math.sin(th)
      return out.set(x, swell(x, z) + 0.006, z)
    }, { radius: 0.008, segments: 160 })
  return normalise([
    { geometry: collar, share: 0.045 },
    { geometry: ripple(hole * 1.75), share: 0.025 },
    { geometry: ripple(hole * 2.7), share: 0.02 },
    ...water,
  ].sort((p, q) => p.share - q.share)) // biggest part last: it takes the rounding remainder
}

/**
 * 'bubbles' — "At the waterline" (Highlights): a loose plume of rising air
 * bubbles. Hollow sphere shells of many sizes: packed at the bottom where the
 * plume starts, thinning, spreading and drifting to the right as they rise,
 * and growing on the way up (as real bubbles do); a few big, slightly
 * squashed ones near the top and a fizz of tiny ones around the column.
 * Small bubbles get a little more than their area's worth of dots, so even
 * the tiniest still reads as a glint.
 */
function bubbles() {
  const rand = seeded(37)
  const bell = () => (rand() + rand() + rand() - 1.5) * 1.15 // soft bell curve, about -1.7 … 1.7
  const placed = []
  const fits = (x, y, z, r) => placed.every((q) => (q.x - x) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2 > (q.r + r + 0.025) ** 2)
  // the plume's centre line (t = 0 bottom … 1 top): drifts right, with a lazy wobble
  const centreX = (t) => 0.42 * t + 0.14 * Math.sin(t * 5.2 + 0.4)
  const add = (t, r, kind, spread = 1) => {
    for (let tries = 0; tries < 40; tries++) {
      const width = (0.12 + 0.55 * t) * spread
      const x = centreX(t) + bell() * width
      const y = -2 + 4 * t
      const z = bell() * width * 0.75
      if (fits(x, y, z, r)) {
        placed.push({ x, y, z, r, kind })
        return
      }
      t = Math.min(1, Math.max(0, t + (rand() - 0.5) * 0.05))
    }
  }
  // a few big wobbly bubbles high in the plume (placed first so they fit)
  for (const t of [0.6, 0.75, 0.87, 0.96]) add(t, 0.16 + rand() * 0.1, 'big', 0.8)
  // the column: denser low down (t skewed toward 0), bigger as they rise
  for (let i = 0; i < 72; i++) {
    const t = rand() ** 1.7
    add(t, 0.034 + (0.03 + 0.1 * t) * rand() ** 1.5, 'main')
  }
  // fizz: tiny bubbles scattered a little wider than the column
  for (let i = 0; i < 110; i++) add(rand() ** 1.3, 0.011 + 0.012 * rand(), 'fizz', 1.35)

  const parts = placed.map((q) => {
    const segments = Math.round(Math.min(32, Math.max(8, q.r * 120)))
    const geometry = place(new THREE.SphereGeometry(q.r, segments, Math.max(6, Math.round(segments * 0.7))), {
      position: [q.x, q.y, q.z],
      rotation: [0, 0, q.kind === 'big' ? (rand() - 0.5) * 0.5 : 0],
      scale: q.kind === 'big' ? [1.06, 0.84, 1.06] : [1, 1, 1], // big bubbles flatten as they rise
    })
    // dots ∝ r^1.2 (not area ∝ r²): small bubbles stay visible, big ones airy
    return { geometry, r: q.r, share: q.kind === 'fizz' ? 0 : q.r ** 1.2 }
  })
  const fizz = parts.filter((p) => p.share === 0)
  const solid = normalise(parts.filter((p) => p.share > 0)).map((p) => ({ ...p, share: p.share * 0.9 }))
  fizz.forEach((p) => (p.share = 0.1 / fizz.length)) // the fizz shares 10% evenly
  // biggest bubble last: it absorbs any rounding remainder
  return [...fizz, ...solid].sort((p, q) => p.r - q.r).map(({ geometry, share }) => ({ geometry, share }))
}

/** How wide the berg's underwater body is at each depth (0 = waterline … 1 = keel). */
const KEEL_PROFILE = [
  [0, 0.6], [0.05, 0.82], [0.15, 0.98], [0.28, 1.04], [0.42, 0.96], [0.56, 0.82],
  [0.68, 0.66], [0.79, 0.5], [0.88, 0.34], [0.95, 0.18], [1, 0],
]

/** The small tip above the water in the classic "tip of the iceberg" picture. */
const TIP_PROFILE = [
  [-1, 0.02], [-0.84, 0.28], [-0.62, 0.52], [-0.38, 1], [-0.14, 0.8], [0.12, 0.9], [0.4, 0.6], [0.68, 0.42], [0.88, 0.2], [1, 0.02],
]

/**
 * 'submergedBerg' — "Beneath the surface" (About): the huge hidden body of
 * the iceberg, as in the classic tip-of-the-iceberg diagram. The waterline
 * is at the top: a small tip pokes above it and a sheet of water spreads
 * out from it; below, a massive faceted body swells out under the surface,
 * leans and bulges, then tapers down to a deep keel. Dots thin out with
 * depth (sunlit near the top, fading into the dark below), which makes it
 * feel heavy and deep. About 0.85 : 1 (width : height), the waterline sheet
 * being the widest part.
 */
function submergedBerg() {
  const depthDown = 3.7 // from the waterline to the keel
  const ax = 1.3 // half width at the widest point
  const az = 0.85 // half depth front-to-back
  const { fbm } = makeNoise(41)
  // the body leans: its centre drifts right, then back, on the way down
  const centreX = (v) => 0.24 * Math.sin(v * 2.3) - 0.06
  // a bulge on one side of the body: strongest at angle `at` and depth `v0`
  const bulge = (t, v, at, v0, spread, reach) => {
    const d = Math.atan2(Math.sin(t - at), Math.cos(t - at)) / spread
    return Math.exp(-d * d - ((v - v0) / reach) ** 2)
  }
  const bodyAt = (u, v, out) => {
    const t = u * Math.PI * 2
    const c = Math.cos(t)
    const s = Math.sin(t)
    // big lobes + smaller crags, so the outline is never a smooth cone
    const lobes = 1 + 0.24 * fbm(c * 1.1 + 2.3, v * 2.4, s * 1.1)
    const crags = 1 + 0.08 * fbm(c * 3.6, v * 7.5 + 4.1, s * 3.6)
    // an underwater shoulder pushing out left, and a smaller one lower right
    const shoulders = 1 + 0.36 * bulge(t, v, Math.PI - 0.2, 0.3, 0.75, 0.14) + 0.2 * bulge(t, v, 0.3, 0.62, 0.8, 0.12)
    const r = lerpTable(KEEL_PROFILE, v) * lobes * crags * shoulders
    // rows wander up and down a little (not flat slices), but the waterline stays level
    const y = -v * depthDown + depthDown * 0.03 * Math.min(1, v / 0.06) * fbm(c * 2.1, v * 5.5 + 9.2, s * 2.1)
    return out.set(centreX(v) + ax * r * c, y, az * r * s)
  }
  const body = facet(gridSurface(22, 16, bodyAt), (m) => [centreX(-m.y / depthDown), m.y, 0])
  // depth bands: full density near the surface, a third of it at the keel
  // (and shattered into brighter / darker facets like the hero berg)
  const cuts = [0.2, 0.42, 0.66]
  // crisp ridges (read before shatter() splits the body up), but not round the
  // keel's point, where all the faces meet and would draw a bright star
  const edges = creases(body, 34, 0.008, (m) => -m.y < depthDown * 0.86)
  const bodyParts = shatter(body, 42, 0.68, {
    densities: [1, 0.8, 0.58, 0.36],
    of: (m) => {
      const k = cuts.findIndex((cut) => -m.y / depthDown < cut)
      return k === -1 ? cuts.length : k
    },
  })

  // the flat cut at the waterline (the berg's outline in the water)
  const rim = new THREE.Vector3()
  const cap = facet(
    gridSurface(26, 3, (u, v, out) => {
      bodyAt(u, 0, rim)
      return out.set(centreX(0) + (rim.x - centreX(0)) * v, 0, rim.z * v)
    }),
    (m) => [m.x, -1, m.z],
  )
  // the tip above the water: a small berg of its own
  const tip = place(iceDome({ width: 1.05, depth: 0.62, height: 0.5, profile: TIP_PROFILE, seed: 43, cols: 40 }), {
    position: [centreX(0) + 0.06, -0.02, 0],
  })
  // the surface spreading out from the berg, fading away from it
  const outer = { x: 1.8, z: 1.25 }
  const sea = smooth(
    gridSurface(72, 8, (u, v, out) => {
      bodyAt(u, 0, rim)
      const t = u * Math.PI * 2
      const k = v ** 0.85
      const x = rim.x + (outer.x * Math.cos(t) + centreX(0) - rim.x) * k
      const z = rim.z + (outer.z * Math.sin(t) - rim.z) * k
      return out.set(x, 0.012 * Math.sin(x * 6 + z * 3), z)
    }),
    (m) => [m.x, -10, m.z],
  )
  const seaBands = splitTriangles(sea, 3, (m) => {
    const r = Math.hypot((m.x - centreX(0)) / outer.x, m.z / outer.z)
    return r < 0.62 ? 0 : r < 0.82 ? 1 : 2
  })
  const water = byDensity(
    seaBands.map((geometry, i) => ({ geometry, density: [1, 0.5, 0.18][i] })),
    0.09,
  )
  return normalise([
    { geometry: cap, share: 0.03 },
    { geometry: edges, share: 0.12 },
    ...water,
    { geometry: tip, share: 0.08 },
    ...bodyParts,
  ].sort((p, q) => p.share - q.share)) // biggest part last: it takes the rounding remainder
}

/**
 * 'sonarRings' — "Soundings" (Testimonials): sonar pulses spreading out from
 * a small emitter. Five thin rings, fading as they spread (the outer two
 * break up into arcs, like faint echoes), a sweep wedge that fades behind its
 * bright leading edge, and a few echo "blips" in the swept area. Everything
 * lies flat in XZ: give the layout rx ≈ 0.6 so the rings read as ellipses,
 * and a small POSITIVE spin to turn the sweep (the rings are circles, so only
 * the wedge and blips visibly move).
 */
function sonarRings() {
  const rand = seeded(71)
  // three builds rings in XY; this lays them flat in XZ, facing up (+y), and
  // sends a ring angle θ to the plane angle −θ (see flatSector)
  const lieFlat = [-Math.PI / 2, 0, 0]
  // a flat slice of a disc between two radii, for plane angles from → from + length
  // (plane angle: 0 = +x, π/2 = +z, toward the viewer once tilted)
  const flatSector = (inner, outer, from, length, segments) =>
    place(new THREE.RingGeometry(inner, outer, segments, 2, -(from + length), length), { rotation: lieFlat })
  const parts = [
    // the emitter: a small ball and a tight halo ring
    { geometry: new THREE.SphereGeometry(0.07, 20, 14), share: 0.04 },
    { geometry: place(new THREE.TorusGeometry(0.2, 0.01, 5, 64), { rotation: lieFlat }), share: 0.025 },
  ]
  // the pulses: dots per unit of length fall off as they spread
  const radii = [0.48, 0.86, 1.25, 1.63, 2]
  radii.forEach((r, i) => {
    const perLength = 0.012 * (1 - i * 0.16)
    if (i < 3) {
      parts.push({ geometry: place(new THREE.TorusGeometry(r, 0.011, 5, 220), { rotation: lieFlat }), share: perLength * Math.PI * 2 * r })
      return
    }
    // outer pulses: broken arcs with random gaps, like faint echoes
    const arcs = i === 3 ? 4 : 5
    const slot = (Math.PI * 2) / arcs
    let start = rand() * Math.PI * 2
    for (let k = 0; k < arcs; k++) {
      const length = slot * (0.5 + 0.35 * rand())
      parts.push({
        geometry: place(new THREE.TorusGeometry(r, 0.011, 5, 72, length), { rotation: [-Math.PI / 2, 0, start] }),
        share: perLength * length * r,
      })
      start += slot
    }
  })
  // the sweep. Spin turns the plane so its angles DEcrease (a positive spin
  // carries a point at plane angle φ to φ − spin), so the bright leading edge
  // sits at the smallest angle and the fading trail follows at larger ones.
  const lead = -0.5 // leading edge, plane angle in radians
  const inner = 0.22
  const outer = 2.02
  parts.push({ geometry: flatSector(inner, outer, lead - 0.012, 0.024, 2), share: 0.035 })
  const slice = 0.09
  for (let k = 0; k < 8; k++) {
    parts.push({ geometry: flatSector(inner, outer, lead + k * slice, slice, 3), share: 0.022 * Math.pow(0.68, k) })
  }
  // echo blips: small bright dots on the rings, in the area just swept
  for (let k = 0; k < 6; k++) {
    const r = radii[1 + Math.floor(rand() * 4)] + (rand() - 0.5) * 0.06
    const angle = lead + 0.12 + rand() * 1.1
    parts.push({
      geometry: new THREE.SphereGeometry(0.022 + rand() * 0.014, 10, 8).translate(r * Math.cos(angle), 0, r * Math.sin(angle)),
      share: 0.005,
    })
  }
  // smallest first, so the largest ring ends last and takes the rounding remainder
  return normalise(parts.sort((p, q) => p.share - q.share))
}

/**
 * 'sidLogo' — stand-in for /models/sid-logo.svg while it loads: three slabs
 * where the S, I and D sit in the wordmark (same 1.1 : 1 proportions and
 * extrusion depth), so the real letters form in place instead of jumping.
 */
function sidLogo() {
  // [left, right] of each letter in the SVG's units (it is 44.1 tall)
  const letters = [[2.7, 20.82], [22.82, 31.28], [33.28, 51.4]]
  // svgShape's default thickness: depth 0.17 of the height + a 0.025 bevel on each face
  const thickness = 44.1 * (0.17 + 2 * 0.025)
  const parts = letters.map(([x0, x1]) => ({
    geometry: place(new THREE.BoxGeometry(x1 - x0, 44.1, thickness), { position: [(x0 + x1) / 2 - 27.05, 0, 0] }),
    share: x1 - x0,
  }))
  return normalise(parts)
}

/**
 * 'duneField' — stand-in for the contact scene's picture (two people shaking
 * hands on a field of dunes, scripts/paint-contact-handshake.py) while it
 * loads, or if it can't: the ground alone, as sweeping dotted arcs where the
 * picture has its dunes — so the figures form on a ground that is already
 * there. The dots are placed here, in the picture's own frame, so unlike the
 * other builders this returns the finished shape — { points, normals,
 * imageRect } with exactly `count` dots — instead of parts to sample.
 * (`imageRect`: the part of the picture the dots cover, which is how the
 * scene is laid over its element — see Choreography._anchorFollow.)
 */
function duneField(count) {
  const rand = seeded(47)
  const ease = (e0, e1, x) => {
    const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1)
    return t * t * (3 - 2 * t)
  }
  // The painter's view of the ground: a point x across and z deep (z = 1 is
  // the picture's bottom edge) is at u, v — fractions of the picture's width
  // and height.
  const ASPECT = 2400 / 560 // the picture's proportions
  const HORIZON = 0.4 // where the ground meets the sky
  const ACROSS = (1 - HORIZON) / ASPECT
  const project = (cx, cz, r, th, out) => {
    out.z = cz + r * Math.sin(th)
    out.u = 0.5 + (ACROSS * (cx + r * Math.cos(th))) / out.z
    out.v = HORIZON + (1 - HORIZON) / out.z
    return out
  }
  // How densely the picture is dotted there: most round the middle (where the
  // figures stand), melting into the horizon, thinning out to the sides and
  // toward the bottom (which sits behind the panel's glass).
  const density = (u, v) =>
    (0.26 + 0.74 * Math.exp(-(((u - 0.5) / 0.2) ** 2))) *
    (0.4 + 0.6 * ease(-0.02, 0.14, (v - HORIZON) / (1 - HORIZON))) *
    (1 - 0.72 * ease(0.7, 0.96, v)) *
    ease(0, 0.07, u) *
    ease(1, 0.93, u)
  // The dunes' crests ring two far-off centres on the ground, a little wider
  // apart with distance (every other ring of the picture's is plenty here):
  // [centre x, centre z, first radius, gap, the gap's growth, rings, strength]
  const FAMILIES = [
    [-5.2, 1.2, 2.4, 0.085, 0.012, 64, 1.35],
    [6.5, 7.5, 3.0, 0.14, 0.02, 34, 0.85],
  ]
  // Each ring, cut into short pieces: the ones inside the picture are kept,
  // weighted by their length on screen × how densely dotted they should be.
  const pieces = [] // [cx, cz, r, θ, Δθ, running total of the weights]
  // (0 outside the picture)
  const dotted = (p) => (p.z > 0.92 && p.u > 0 && p.u < 1 && p.v < 1 ? density(p.u, p.v) : 0)
  let a = {}
  let b = {}
  let total = 0
  for (const [cx, cz, first, gap, growth, rings, strength] of FAMILIES) {
    let r = first
    for (let k = 0; k < rings; k++) {
      r += gap + growth * k
      if (k % 2) continue
      const steps = Math.ceil(r * 60)
      const dth = (Math.PI * 2) / steps
      let da = dotted(project(cx, cz, r, 0, a))
      for (let i = 0; i < steps; i++) {
        const db = dotted(project(cx, cz, r, (i + 1) * dth, b))
        if (da > 0 && db > 0) {
          const d = ((da + db) / 2) * strength
          total += Math.hypot((b.u - a.u) * ASPECT, b.v - a.v) * d * d
          pieces.push(cx, cz, r, i * dth, dth, total)
        }
        // this piece's end is the next one's start
        ;[a, b] = [b, a]
        da = db
      }
    }
  }
  a = {} // (scratch for the dots below)

  // `count` dots along the pieces, evenly by weight (a hair off the line each,
  // like the picture's dotted strokes)
  const points = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const rect = [1, 1, 0, 0] // u0, v0, u1, v1 of the dots
  let p = 0
  for (let i = 0; i < count; i++) {
    const target = ((i + rand()) / count) * total
    while (p < pieces.length - 6 && pieces[p + 5] < target) p += 6
    project(pieces[p], pieces[p + 1], pieces[p + 2], pieces[p + 3] + rand() * pieces[p + 4], a)
    const u = a.u + ((rand() - 0.5) * 0.0026) / ASPECT
    const v = a.v + (rand() - 0.5) * 0.0026
    points[i * 3] = (u - 0.5) * ASPECT
    points[i * 3 + 1] = 0.5 - v
    // in depth like the picture's ground (config.models.handshake.image.scene:
    // it runs 0.1 of the width toward the viewer between the horizon and the bottom edge)
    points[i * 3 + 2] = 0.1 * ASPECT * ((v - HORIZON) / (1 - HORIZON) - 0.35)
    normals[i * 3 + 2] = 1 // flat, facing the viewer
    rect[0] = Math.min(rect[0], u)
    rect[1] = Math.min(rect[1], v)
    rect[2] = Math.max(rect[2], u)
    rect[3] = Math.max(rect[3], v)
  }
  // Shuffled, so no run of particles (the first to form, the ones a phone
  // leaves out…) is one stretch of one ring
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    for (let c = 0; c < 3; c++) {
      const t = points[i * 3 + c]
      points[i * 3 + c] = points[j * 3 + c]
      points[j * 3 + c] = t
    }
  }
  return { points, normals, imageRect: rect }
}

export const proceduralBuilders = {
  ringPlanet,
  planet,
  satellite,
  astronaut,
  logo,
  sidLogo,
  duneField,
  iceberg,
  waterSurface,
  bubbles,
  submergedBerg,
  sonarRings,
}
