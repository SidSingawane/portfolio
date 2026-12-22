import { defineConfig } from 'vite'
import glsl from 'vite-plugin-glsl'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Dev-only: lets you test the loading countdown on a "slow network" without
 * DevTools. Model requests (anything under /models/, plus the hero image in
 * /assets/) can carry these flags (added by ModelLibrary from page flags):
 *   ?kbps=40   stream the file at 40 KB/s (with a real Content-Length, so the
 *              page sees smooth byte progress)
 *   ?block=1   never answer (simulates a request that hangs)
 *   ?fail=1    answer with a 500 error
 * Never included in production builds (apply: 'serve').
 */
function devModelNetwork() {
  return {
    name: 'dev-model-network',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url, 'http://localhost')
        const flagged = ['kbps', 'block', 'fail'].some((k) => url.searchParams.has(k))
        if (!flagged || !/^\/(models|assets)\//.test(url.pathname)) return next()
        const file = path.join(server.config.publicDir, url.pathname)
        if (url.searchParams.has('fail')) {
          res.statusCode = 500
          return res.end('simulated failure')
        }
        if (url.searchParams.has('block')) {
          req.on('close', () => res.destroy())
          return // never respond
        }
        if (!fs.existsSync(file)) return next() // normal 404
        const data = fs.readFileSync(file)
        const kbps = Math.max(1, Number(url.searchParams.get('kbps')) || 40)
        const types = { '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }
        res.setHeader('Content-Type', types[path.extname(url.pathname).toLowerCase()] || 'application/octet-stream')
        res.setHeader('Content-Length', data.length)
        res.setHeader('Cache-Control', 'no-store')
        const chunk = Math.max(1024, Math.round((kbps * 1024) / 10)) // 10 chunks per second
        let offset = 0
        const timer = setInterval(() => {
          if (res.destroyed) return clearInterval(timer)
          res.write(data.subarray(offset, offset + chunk))
          offset += chunk
          if (offset >= data.length) {
            clearInterval(timer)
            res.end()
          }
        }, 100)
        req.on('close', () => clearInterval(timer))
      })
    },
  }
}

/**
 * Clean URLs in dev and preview, mirroring the production rewrites in
 * vercel.json (/work → index.html, /optionsstrategy → case-study-options.html…),
 * so links behave the same locally as on Vercel.
 */
function vercelRewrites() {
  const rules = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8')).rewrites || []
  const map = new Map(rules.map((r) => [r.source.replace(/\/$/, ''), r.destination]))
  const rewrite = (req, res, next) => {
    const url = new URL(req.url, 'http://localhost')
    const dest = map.get(url.pathname.replace(/\/$/, ''))
    if (dest) req.url = dest + url.search
    next()
  }
  return {
    name: 'vercel-rewrites',
    // (block bodies: a function returned from these hooks would be run as a post-hook)
    configureServer(server) {
      server.middlewares.use(rewrite)
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite)
    },
  }
}

/** Every page is its own HTML entry (the home page plus the case studies). */
const pages = ['index', 'case-study-options', 'case-study-homepage', 'case-study-arc', 'case-study-ao']

export default defineConfig({
  // 'mpa' turns off the SPA fallback, so a missing /models/x.glb returns a real
  // 404 instead of index.html — that's how we detect missing models cleanly.
  appType: 'mpa',
  plugins: [
    // Lets us `import vertex from './shaders/x.vert.glsl'` as a plain string.
    // `#include ./chunk.glsl` inside a shader pulls in shared chunks.
    glsl({
      include: ['**/*.glsl', '**/*.vert', '**/*.frag'],
      // Strip comments/whitespace from shaders in production builds only,
      // so the commented source stays readable while developing.
      minify: process.env.NODE_ENV === 'production',
    }),
    devModelNetwork(),
    vercelRewrites(),
  ],
  server: {
    // LAN only when asked (LAN=1 npm run dev), e.g. to test on a phone
    host: process.env.LAN ? true : 'localhost',
    port: 5180,
  },
  build: {
    // safari15 lowers the newest syntax three.js ships (class static blocks),
    // so iPhones on iOS 15 can still run the site
    target: ['es2022', 'safari15'],
    chunkSizeWarningLimit: 1200,
    // Built JS/CSS go to /_app/, so they never mix with the hand-made files in
    // public/assets/ (which are served as-is at /assets/).
    assetsDir: '_app',
    rollupOptions: {
      input: Object.fromEntries(pages.map((name) => [name, path.resolve(`${name}.html`)])),
    },
  },
})
