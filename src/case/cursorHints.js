import { config } from '../config.js'
import { caseConfig } from './settings.js'

// What the engine cursor grows over (must match HOVER_TARGETS in Cursor.js).
const HOVER_TARGETS = '[data-cursor], a, button'

/**
 * Gives the engine cursor sensible sizes on the case-study pages, without
 * touching their markup.
 *
 * The cursor dot (src/cursor/Cursor.js) grows into a 100px inverting
 * circle over every link and button, unless the element carries its own
 * data-cursor="px". These pages are full of small text links (nav, table of
 * contents, footer), where 100px would swallow the text around them. So:
 *
 *   1. Known elements get the sizes listed in caseConfig.cursor.sizes.
 *   2. Any other link / button without data-cursor is sized from its own
 *      height the moment the pointer reaches it (a capture listener, so it
 *      runs before the cursor's own pointerover handler reads the value).
 *
 * Elements that already have data-cursor in the HTML are never changed.
 * destroy() removes every attribute this added.
 */
export class CursorHints {
  constructor() {
    this.enabled = config.cursor.enabled // no cursor on touch devices → nothing to size
    this._touched = new Set() // elements whose data-cursor we set (cleaned up in destroy)
    if (!this.enabled) return

    for (const [selector, px] of caseConfig.cursor.sizes) {
      for (const el of document.querySelectorAll(selector)) {
        if (el.hasAttribute('data-cursor')) continue
        this._set(el, px)
      }
    }

    this._onOver = (e) => {
      const el = e.target?.closest?.(HOVER_TARGETS)
      if (!el) return
      // Our own automatic sizes are re-measured on every visit (layouts are
      // responsive); sizes from the list above or from the HTML are kept.
      if (el.hasAttribute('data-cursor') && !el.hasAttribute('data-cursor-auto')) return
      const a = caseConfig.cursor.auto
      const h = el.getBoundingClientRect().height
      if (!h) return
      const px = Math.round(Math.min(a.max, Math.max(a.min, h * a.factor)))
      this._set(el, px)
      el.setAttribute('data-cursor-auto', '')
    }
    document.addEventListener('pointerover', this._onOver, true)
  }

  _set(el, px) {
    el.setAttribute('data-cursor', String(px))
    this._touched.add(el)
  }

  destroy() {
    if (this._onOver) document.removeEventListener('pointerover', this._onOver, true)
    for (const el of this._touched) {
      el.removeAttribute('data-cursor')
      el.removeAttribute('data-cursor-auto')
    }
    this._touched.clear()
  }
}
