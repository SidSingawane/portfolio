import { config } from '../config.js'

/**
 * ─────────────────────────────────────────────────────────────
 *  CASE-STUDY TWEAKABLES — the "light" particle mode of the four
 *  case-study pages (no morphing shapes: dot grid, ambient dust,
 *  cursor dot + trailing disc + lens). Everything not listed here
 *  comes straight from src/config.js, so both pages share one look.
 * ─────────────────────────────────────────────────────────────
 */
export const caseConfig = {
  // ── Ambient dust (src/particles/Ambient.js) ──
  ambient: {
    // A touch dimmer than the home page (config.ambient.alpha = 1): these are
    // long reading pages, the dust should sit behind the copy, not compete.
    alpha: config.ambient.alpha * 0.8,
    fadeIn: 1.6, // seconds to fade in once the loading screen leaves
    delay: 0.15, // …starting this long after it starts leaving
  },

  // ── Dot grid (src/scene/DotGrid.js) ──
  dotGrid: {
    fadeIn: config.dotGrid.fadeIn, // seconds (same as the home page)
  },

  // ── Cursor lens on the dust (src/case/CaseLens.js) ──
  lens: {
    // The lens plane sits at the dust cloud's centre (config.ambient.center),
    // like the home page's sits at the current model.
    // Push × config.lens.push. The home page pushes the MODEL dots 3× harder
    // while they are dust (config.lens.dustPush); here there is only dust, and
    // a sparse cloud needs a stronger bulge to read — 2 sits in between.
    push: 2,
  },

  // ── Camera mouse swing (config.camera.swing) ──
  swing: {
    scale: 1, // × config.camera.swing.angle (1 = exactly like the home page, 0 = off)
  },

  // ── Cursor dot sizes over links (src/case/cursorHints.js) ──
  // The engine cursor grows to config.cursor.hoverSize (100px) over EVERY
  // link / button unless the element says otherwise with data-cursor="px".
  // The case-study pages are full of small text links, so these get a size.
  cursor: {
    sizes: [
      // [selector, px]
      ['.nav-links a, .mobile-drawer-link, .cs-toc__link, .skip-link', 44], // text links
      ['.sound-toggle, .nav-toggle, .copy-button', 44], // small icon buttons
      ['.nav-logo', 56],
      ['.footer-social-link', 56],
      ['.cs-back-link', 60],
      ['.nav-cta, .mobile-drawer-cta, .closing-actions .button', 64], // pill buttons
      ['.cs-next-card', 64], // previous / next project cards (else auto caps them at 100px)
    ],
    // Any other link / button without data-cursor: sized from its own height
    // (height × factor, between min and max px), so nothing balloons.
    auto: { factor: 1.5, min: 36, max: config.cursor.hoverSize },
  },

  // Seconds after which scrolling is unlocked even if the loading screen
  // never reports that it finished (its CSS failsafe hides it at 6 s).
  loaderFailsafe: 6.5,
}
