# Siddharth — portfolio (particle edition)

The portfolio with a scroll-driven Three.js particle layer. The content, the
loading screen and the site's own behaviours (nav, drawer, sound, card glow,
depth gauge, clean URLs…) are the original site's. On top of it, a particle
cloud forms a shape per section and dissolves into dust between them:

| Section | Copy | Particles form |
|---|---|---|
| Hero | "Creating artifacts…" | the iceberg, sampled from `public/assets/iceberg-dark.webp` (its real colours) |
| Featured work | Above the surface | the water surface |
| Highlights | At the waterline | rising bubbles |
| About | Beneath the surface | the submerged body of the berg |
| Testimonials | Soundings | sonar rings |
| Contact | Let's have a word? | the Sid wordmark (`public/models/sid-logo.svg`) |

The case studies keep their layout and get the light version: drifting dust,
the dot grid, the cursor and its lens.

## Run it

```bash
npm install
npm run dev        # http://localhost:5180 (clean URLs like /work and /arcds work too)
npm run build      # production build → dist/
npm run preview    # serve dist/ (Vite's preview port, 4173 by default)
```

The dev port is 5180 (`server.port` in `vite.config.js`, and the `portfolio`
entry in `.claude/launch.json`). If 5180 is already taken, `npm run dev` does
not fail: Vite moves to the next free port (5181, 5182…) and prints the URL it
actually used, so check the terminal. The `.claude/launch.json` entry passes
`--strictPort`, so it stops with an error instead of switching ports.
`server.host` is on, so phones on the same network can open the printed
Network URL.

Vercel builds it with `npm run build` and serves `dist/` (see `vercel.json`,
which also holds the clean-URL rewrites).

### Handy URL flags (dev)

`?debug` FPS meter · `?debug=orbit` orbit camera · `?reduced-motion` preview
the reduced-motion version · `?test` 500 particles · `?throttle=40` stream the
hero image at 40 KB/s · `?block-hero` / `?fail-hero` test the iceberg fallback.

## Where things live

| What | Where |
|---|---|
| Copy, links, images | `index.html`, `case-study-*.html` |
| Page styles | `src/styles/site.css`, `case-study.css` (the original styles) |
| Particle look, shapes per section, camera, transitions, palette | `src/config.js` |
| Hero iceberg sampling (crop, depth, brightness) | `config.models.iceberg.image` → options in `src/particles/imageShape.js` |
| Light that fades as the page dives (glow from the top, drawn by the dot grid) | `config.depthLight` → `src/scene/DotGrid.js` |
| Sonar pulses through the rings when the testimonials arrive | `config.sonarPulse` → `src/scroll/SonarPulse.js` + `ParticleSystem.pulse()` |
| Wake behind a fast cursor (desktop) | `config.wake` → `src/cursor/MouseLens.js` |
| Cards floating as they scroll (tilt, 3D roll, shrink) | `config.floatCards` → `src/site/floatCards.js` |
| Ocean shapes | `src/particles/procedural.js` |
| The original site's behaviours | `src/site/` (loader, drawer, routes, sound, card glow…) |
| Home page start-up | `src/main.js` (loader) → `src/app.js` (particles) |
| Case-study pages | `src/case.js` → `src/case/` |
| Static files | `public/assets/` (served at `/assets/…`) |
