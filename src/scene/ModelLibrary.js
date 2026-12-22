import * as THREE from 'three'
import { config } from '../config.js'
import { proceduralBuilders } from '../particles/procedural.js'
import { sampleScene, sampleParts, normalizeShape } from '../particles/sampling.js'
import { buildTarget, checkShape, SCENE_COUNT } from '../particles/targets.js'
import { svgToShape, svgRasterShape } from '../particles/svgShape.js'
import { imageToShape } from '../particles/imageShape.js'

/** What a model URL points at, from its extension (query / hash ignored). */
function fileKind(url) {
  const path = url.split(/[?#]/)[0].toLowerCase()
  if (path.endsWith('.svg')) return 'svg'
  if (/\.(png|webp|jpe?g)$/.test(path)) return 'image'
  return 'gltf'
}

/**
 * Loads models (from /public/models, or any URL) and turns each into a
 * particle shape ({ points, normals }, exactly COUNT positions — plus
 * `colors` for pictures). It never touches the particle system itself —
 * callers hand the shapes to ParticleSystem.setShape().
 *
 *   .glb / .gltf          → surface samples (particles/sampling.js)
 *   .svg                  → extruded logo (particles/svgShape.js)
 *   .png / .webp / .jpg   → picture with alpha → a rounded relief that keeps
 *                           the picture's colours (particles/imageShape.js;
 *                           options from the model's `image` entry)
 *
 * Priority: the hero model is loaded first, with byte-level progress (for the
 * loading screen). The other models load later, in the background.
 */
export class ModelLibrary {
  constructor(count, manager = new THREE.LoadingManager()) {
    this.count = count
    this.manager = manager
    this._loads = 0 // how many load() calls so far (the first one is the hero by default)

    // Files are fetched as raw bytes first (counted by the LoadingManager,
    // with byte progress), so we can peek inside before parsing.
    this.fileLoader = new THREE.FileLoader(manager)
    this.fileLoader.setResponseType('arraybuffer')

    this.loader = null // GLTFLoader, downloaded with the first .glb/.gltf (see _gltf)
    this.draco = null
  }

  /** The glTF loader is only downloaded if a model actually is one (the site's
   *  shapes today come from a picture, an SVG and procedural builders). */
  async _gltf() {
    if (!this.loader) {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ])
      this.loader = new GLTFLoader(this.manager)
      // Meshopt: a common compression (gltfpack, some Sketchfab exports). Tiny.
      this.loader.setMeshoptDecoder(MeshoptDecoder)
      // We only need geometry: every material is swapped for a plain one, so
      // no texture is ever requested or decoded (and models with KTX2/WebP/AVIF
      // textures load fine without the extra decoders).
      this.loader.register(() => ({
        name: 'geometry-only',
        loadMaterial: () => Promise.resolve(new THREE.MeshBasicMaterial()),
      }))
      if (this.draco) this.loader.setDRACOLoader(this.draco)
    }
    return this.loader
  }

  /**
   * DRACOLoader is only downloaded if a model is actually Draco-compressed
   * (or up front when config.loading.preloadDraco is on).
   * (r186: DRACOLoader ships its own decoder files via import.meta.url, and
   * DRACO_GLTF_CONFIG selects the smaller glTF-only decoder build.)
   */
  async ensureDraco({ preload = false } = {}) {
    if (!this.draco) {
      const { DRACOLoader, DRACO_GLTF_CONFIG } = await import('three/examples/jsm/loaders/DRACOLoader.js')
      this.draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG)
      this.loader?.setDRACOLoader(this.draco)
    }
    if (preload) await this.draco.preload()
  }

  /** The procedural stand-in for a model (instant, no network). */
  procedural(name) {
    const def = config.models[name]
    let build = proceduralBuilders[def.fallback]
    if (!build) {
      // A typo or a builder that doesn't exist yet shouldn't stop the site:
      // say so, and stand in with any builder there is.
      const any = Object.keys(proceduralBuilders)[0]
      console.warn(`[models] no procedural builder "${def.fallback}" for ${name} — using "${any}"`)
      build = proceduralBuilders[any]
    }
    // (most builders return parts to sample; one that places its dots itself
    // returns the finished shape)
    const built = build(this.count)
    const shape = built.points ? built : sampleParts(built, this.count)
    return this._finish(name, shape, def, 'procedural')
  }

  /**
   * Download + sample one model. `onProgress(0..1)` reports bytes as they
   * arrive (falls back to the LoadingManager's item count when the server
   * doesn't send a file size). Rejects on 404 / network / parse errors.
   *
   * `hero`: whether this is the hero model (only used by the dev test hooks
   * ?block-hero / ?fail-hero). Defaults to "the first model ever requested
   * from this library" — main.js starts the hero download before any other.
   */
  async load(name, { onProgress, hero } = {}) {
    const def = config.models[name]
    const isHero = hero ?? this._loads === 0
    this._loads++
    if (!def?.url) throw new Error(`[models] ${name} has no url (procedural only)`)
    const url = devTestUrl(def.url, isHero)
    const kind = fileKind(def.url)
    const buffer = await new Promise((resolve, reject) => {
      this.fileLoader.load(
        url,
        resolve,
        (event) => {
          if (!onProgress) return
          if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
          else if (this._itemProgress !== undefined) onProgress(this._itemProgress)
        },
        reject,
      )
    })
    // Picture with alpha → rounded relief in the picture's own colours
    if (kind === 'image') {
      // (`allDots`: a painted scene is sampled with its own, larger count)
      const count = def.allDots ? SCENE_COUNT : this.count
      const shape = await imageToShape(buffer, count, def.image)
      return this._finish(name, shape, def, 'image', count)
    }
    // Flat SVG logo → extruded 3D shape (see particles/svgShape.js)
    if (kind === 'svg') {
      const text = new TextDecoder().decode(buffer)
      let shape
      try {
        shape = svgToShape(text, this.count, def.svg)
      } catch (err) {
        console.warn(`[models] SVGLoader could not read ${def.url} — using the raster fallback`, err)
        shape = await svgRasterShape(text, this.count, def.svg)
        return this._finish(name, shape, def, 'svg-raster')
      }
      return this._finish(name, shape, def, 'svg')
    }
    const loader = await this._gltf()
    if (usesDraco(buffer)) await this.ensureDraco()
    const gltf = await loader.parseAsync(buffer, THREE.LoaderUtils.extractUrlBase(def.url))
    const shape = sampleScene(gltf.scene, this.count)
    disposeScene(gltf.scene)
    return this._finish(name, shape, def, 'glb')
  }

  /** Track the LoadingManager's item-level progress (fallback when no byte sizes). */
  trackManager() {
    this.manager.onProgress = (_url, loaded, total) => {
      this._itemProgress = total ? loaded / total : 0
    }
  }

  _finish(name, shape, def, source, count = this.count) {
    // (only moves points + turns normals; colours stay with their particle)
    normalizeShape(shape, config.modelFitSize, def.rotation)
    // Exactly `count` positions, via the shared target builder (brief §2.2)
    shape.points = buildTarget({ kind: 'shape', name: `${name} (${source})`, points: shape.points, count })
    // …and exactly `count` colours, for shapes that have them (pictures)
    if (shape.colors) shape.colors = buildTarget({ kind: 'shape', name: `${name} colours (${source})`, points: shape.colors, count })
    shape.source = source // where it came from: 'glb' | 'svg' | 'svg-raster' | 'image' | 'procedural'
    return checkShape(name, shape, count)
  }

  dispose() {
    this.draco?.dispose()
  }
}

/**
 * Dev-only test hooks (never in production builds). Add to the page URL:
 *   ?throttle=40      stream model files at 40 KB/s  (like a slow connection)
 *   ?block-hero       the hero model request never finishes (timeout test)
 *   ?fail-hero        the hero model request fails with a server error
 * "The hero" = whichever model load() was told is the hero (`hero: true`),
 * or else the first one requested — so the hooks follow config, whatever
 * the hero model is called. The dev server (vite.config.js) reads these
 * flags on /models/ and /assets/ files and slows / blocks the file.
 */
function devTestUrl(url, isHero) {
  if (!import.meta.env.DEV) return url
  const page = new URLSearchParams(window.location.search)
  const q = new URLSearchParams()
  if (page.has('throttle')) q.set('kbps', page.get('throttle') || '40')
  if (isHero && page.has('block-hero')) q.set('block', '1')
  if (isHero && page.has('fail-hero')) q.set('fail', '1')
  const qs = q.toString()
  return qs ? `${url}${url.includes('?') ? '&' : '?'}${qs}` : url
}

/** Peek at the glTF JSON (no full parse) for the Draco extension. */
function usesDraco(buffer) {
  const view = new DataView(buffer)
  let json
  if (buffer.byteLength >= 20 && view.getUint32(0, true) === 0x46546c67) {
    // .glb: 12-byte header, then the JSON chunk (length, type, data)
    const jsonLength = view.getUint32(12, true)
    json = new Uint8Array(buffer, 20, Math.min(jsonLength, buffer.byteLength - 20))
  } else {
    json = new Uint8Array(buffer) // .gltf is plain JSON
  }
  return new TextDecoder().decode(json).includes('KHR_draco_mesh_compression')
}

function disposeScene(root) {
  root.traverse((o) => {
    o.geometry?.dispose()
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
    mats.forEach((m) => {
      for (const key in m) if (m[key]?.isTexture) m[key].dispose()
      m.dispose()
    })
  })
}
