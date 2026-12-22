import { listen, nextFrame } from './env.js'
import { currentScroll, elementY } from './scrolling.js'

const MAX_DEPTH_METRES = 42
// The section whose arrival at mid-screen is the waterline: above it the
// gauge reads 0 m, from there it descends to −42 m at the end of the page.
const WATERLINE_ID = 'highlights'

/**
 * Depth gauge (home only): how far below the waterline the page has gone,
 * part of the iceberg story. Builds the same DOM as before and appends it
 * to <body>:
 *   .depth-gauge[aria-hidden] > .depth-reading ("0 m" … "−42 m")
 *                             + .depth-track > .depth-fill (--depth: 0..1)
 *                             + .depth-label > span × labels (.is-current shown)
 *
 * - Depth: 0 m until the waterline (#highlights reaching the middle of the
 *   screen), then down to −42 m at the bottom of the page. The fill follows
 *   the same depth, so the reading and the bar never disagree.
 * - Label: the eyebrow of the section at mid-screen ("Above the surface",
 *   "At the waterline"…), read from the page itself so the copy lives in one
 *   place. Sections without an eyebrow keep the one before them (the hero
 *   takes the first one).
 * - .depth-gauge.is-active once the page has scrolled past 45% of the hero.
 *
 * Section positions come from the layout (offsetTop, so a section's reveal
 * transform does not skew them) and are re-measured only when the page
 * resizes. Updates are throttled to one per GSAP tick. Not motion-gated
 * (it is a reading, not an animation); the CSS hides it at 1120px and below.
 *
 * @param {{ scroll?: object }} options
 * @returns {() => void} destroy
 */
export function initDepthGauge({ scroll } = {}) {
  // Anchored to the home hero; case studies (.cs-hero) opt out.
  const anchor = document.querySelector('.hero')
  if (!anchor) return () => {}

  const gauge = document.createElement('div')
  gauge.className = 'depth-gauge'
  gauge.setAttribute('aria-hidden', 'true')
  gauge.innerHTML =
    '<span class="depth-reading">0 m</span>' +
    '<div class="depth-track"><span class="depth-fill"></span></div>' +
    '<span class="depth-label"></span>'
  document.body.appendChild(gauge)

  const fill = gauge.querySelector('.depth-fill')
  const reading = gauge.querySelector('.depth-reading')
  const labelEl = gauge.querySelector('.depth-label')

  // One stop per page section, in page order: where it starts and what the
  // gauge calls that depth.
  const sections = Array.from(document.querySelectorAll('main section[id]'))
  const labels = labelsFor(sections)
  const tops = new Float64Array(sections.length)
  const waterline = document.getElementById(WATERLINE_ID)

  // Every label the gauge can show gets its own span, all stacked in one
  // grid cell with only the current one visible (site.css). The label box is
  // then always as long as the longest of them: the gauge is centred on the
  // screen by its total height, so a shorter label would otherwise shift the
  // reading and the track up and down each time the section changes.
  const labelSpans = new Map()
  labels.forEach((text) => {
    if (!text || labelSpans.has(text)) return
    const span = document.createElement('span')
    span.textContent = text
    labelEl.appendChild(span)
    labelSpans.set(text, span)
  })

  let waterTop = 0
  let scrollable = 0
  let activeAt = 0
  let measured = false
  let ticking = false
  let cancel = null
  let lastMetres = -1
  let lastStop = -2
  let lastFill = -1
  let currentLabel = null

  const measure = () => {
    measured = true
    for (let i = 0; i < sections.length; i++) tops[i] = elementY(sections[i], 0)
    waterTop = waterline ? elementY(waterline, 0) : 0
    // Page height and hero height are layout reads too: taken here, with the
    // rest, rather than on every scroll frame, where a read right after the
    // frame's style writes would force a synchronous layout. Both only change
    // when <main> resizes or the window does, which re-measures.
    scrollable = document.documentElement.scrollHeight - window.innerHeight
    activeAt = anchor.offsetHeight * 0.45
  }

  const update = () => {
    ticking = false
    if (!measured) measure()

    const y = currentScroll(scroll)
    const viewH = window.innerHeight
    const middle = y + viewH / 2

    // Depth below the waterline: 0 until it reaches mid-screen, then the
    // rest of the page maps onto 0..1.
    const start = Math.max(0, waterTop - viewH / 2)
    const span = scrollable - start
    const depth = span > 0 ? Math.min(Math.max((y - start) / span, 0), 1) : 0

    gauge.classList.toggle('is-active', y > activeAt)

    const fillValue = Math.round(depth * 10000) / 10000
    if (fillValue !== lastFill) {
      lastFill = fillValue
      fill.style.setProperty('--depth', fillValue.toFixed(4))
    }

    const metres = Math.round(depth * MAX_DEPTH_METRES)
    if (metres !== lastMetres) {
      lastMetres = metres
      reading.textContent = metres === 0 ? '0 m' : `−${metres} m`
    }

    // The deepest section whose top has reached mid-screen (-1: none yet).
    let stop = -1
    for (let i = 0; i < tops.length; i++) {
      if (tops[i] <= middle) stop = i
    }
    if (stop !== lastStop) {
      lastStop = stop
      const next = labelSpans.get(labels[Math.max(stop, 0)]) || null
      if (next !== currentLabel) {
        currentLabel?.classList.remove('is-current')
        next?.classList.add('is-current')
        currentLabel = next
      }
    }
  }

  // The flag is set BEFORE scheduling: a sleeping GSAP ticker runs the
  // callback synchronously while waking up, i.e. inside nextFrame().
  const schedule = () => {
    if (ticking) return
    ticking = true
    cancel = nextFrame(update)
  }
  // Late images, web fonts and pinned sections change where sections start.
  const remeasure = () => {
    measured = false
    schedule()
  }

  // Native scroll events keep firing under Lenis (it scrolls the window).
  const offs = [listen(window, 'scroll', schedule, { passive: true }), listen(window, 'resize', remeasure, { passive: true })]
  let ro = null
  if ('ResizeObserver' in window) {
    ro = new ResizeObserver(remeasure)
    ro.observe(document.querySelector('main') || document.body)
  }
  update()

  return () => {
    cancel?.()
    offs.forEach((off) => off())
    ro?.disconnect()
    gauge.remove()
  }
}

/**
 * Each section's eyebrow text; a section without one inherits the label
 * before it, and any before the first eyebrow (the hero) take the first.
 */
function labelsFor(sections) {
  const own = sections.map((section) => {
    const eyebrow = section.querySelector('.eyebrow')
    return eyebrow ? eyebrow.textContent.replace(/\s+/g, ' ').trim() : ''
  })
  const first = own.find(Boolean) || ''
  let previous = first
  return own.map((text) => {
    if (text) previous = text
    return previous
  })
}
