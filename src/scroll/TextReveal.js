import gsap from 'gsap'
import { SplitText } from 'gsap/SplitText'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { prefersReducedMotion } from '../config.js'
import { blurOutUnderHeader } from './blurOut.js'

gsap.registerPlugin(SplitText, ScrollTrigger)

/**
 * SplitText typography for every element with [data-split]:
 *   data-split="heading" → split into lines + words, words slide up
 *   data-split="text"    → split into lines, lines slide/fade up
 *
 * Two separate animations, on separate elements, so they never fight:
 *   1. REVEAL   — the inner words/lines rise out of a clipping mask
 *   2. BLUR-OUT — each line's MASK blurs + fades as it scrolls up under
 *                 the fixed header (scrubbed to the scroll position)
 *
 * Elements inside #hero are not revealed on scroll — the hero entrance
 * calls playIntro() instead.
 *
 * Splitting happens right away (so the hero copy is ready for its intro),
 * but the scroll-driven parts (reveals + blur-outs) only start once
 * enableScroll() is called after the hero entrance.
 */
export class TextReveal {
  constructor({ header } = {}) {
    this.header = header
    this.items = []
    this.scrollEnabled = false
    document.querySelectorAll('[data-split]').forEach((el) => this._setup(el))
  }

  /** Turn on the scroll-triggered reveals + blur-outs (after the hero intro). */
  enableScroll() {
    if (this.scrollEnabled) return
    this.scrollEnabled = true
    this.items.forEach((item) => item.self && this._build(item, item.self))
  }

  /** Where text starts to blur: the bottom edge of the floating nav pill. */
  _headerBottom() {
    return this.header ? Math.max(0, this.header.getBoundingClientRect().bottom) : 80
  }

  _setup(el) {
    const item = {
      el,
      kind: el.dataset.split,
      intro: !!el.closest('#hero'),
      revealed: false,
      ctx: null,
      targets: null,
    }
    // autoSplit re-splits when fonts finish loading or the width changes,
    // and onSplit rebuilds the animations for the new lines.
    item.split = SplitText.create(el, {
      type: item.kind === 'heading' ? 'lines,words' : 'lines',
      mask: 'lines',
      // Screen readers: headings/links get an aria-label with the full text
      // ('auto'). Paragraphs can't carry a label, so their split pieces stay
      // readable instead ('none') — keeping the <strong> highlights too.
      aria: item.kind === 'heading' ? 'auto' : 'none',
      // tr-* (not split-*): the case-study pages' own word reveal uses split-*
      linesClass: 'tr-line',
      wordsClass: 'tr-word',
      autoSplit: true,
      onSplit: (self) => {
        item.self = self
        this._build(item, self)
      },
    })
    this.items.push(item)
  }

  _build(item, self) {
    item.ctx?.revert()
    item.ctx = gsap.context(() => {
      const heading = item.kind === 'heading'
      item.targets = heading ? self.words : self.lines

      // ── 1. Reveal ──
      if (item.revealed) {
        gsap.set(item.targets, { yPercent: 0, opacity: 1 })
      } else {
        gsap.set(item.targets, prefersReducedMotion ? { opacity: 0 } : { yPercent: 115, opacity: heading ? 1 : 0 })
        if (!item.intro && this.scrollEnabled) {
          ScrollTrigger.create({
            trigger: item.el,
            start: 'top 88%',
            once: true,
            onEnter: () => this.reveal(item),
          })
        }
      }

      // ── 2. Blur-out under the header (one scrubbed trigger per line) ──
      if (!prefersReducedMotion && this.scrollEnabled) {
        self.masks.forEach((mask) => blurOutUnderHeader(mask, () => this._headerBottom()))
      }
    }, item.el)
  }

  reveal(item, delay = 0) {
    if (item.revealed) return null
    item.revealed = true
    const heading = item.kind === 'heading'
    if (prefersReducedMotion) {
      return gsap.to(item.targets, { opacity: 1, duration: 0.6, delay, stagger: 0.04 })
    }
    return gsap.to(item.targets, {
      yPercent: 0,
      opacity: 1,
      delay,
      // The hero intro keeps its long, slow rise; section headings / text
      // revealed on scroll land faster so they never trail the reader.
      duration: item.intro ? (heading ? 1.3 : 1.1) : 0.8,
      ease: 'expo.out',
      stagger: heading ? 0.07 : 0.1,
    })
  }

  /** Reveal the hero copy (called during the hero entrance).
   *  Resolves when every hero line has finished revealing. */
  playIntro(delay = 0) {
    const tweens = this.items.filter((i) => i.intro).map((item, n) => this.reveal(item, delay + n * 0.35))
    return Promise.all(tweens.filter(Boolean).map((t) => t.then()))
  }

  destroy() {
    this.items.forEach((i) => {
      i.ctx?.revert()
      i.split.revert()
    })
    this.items.length = 0
  }
}
