import gsap from 'gsap'
import { listen, hoverFinePointer, reducedMotion } from './env.js'

const SELECTOR = [
  '.project-card',
  '.stat-card',
  '.testimonial-card',
  '.cs-card',
  '.cs-metric-card',
  '.cs-quote-card',
  // The two big standalone panels. Hooked by name, NOT via their shared
  // .glass-panel class: that class is also on .floating-nav and
  // .mobile-drawer, and the nav pill already owns its ::after for the rim.
  '.about-copy',
  '.closing-panel',
  // Highlights bento tiles, cards in their own right.
  '.bento-item',
].join(',')

// How far outside a card's edge the glow starts picking it up: roughly a
// quarter-second of lead-in at a normal approach speed, so the arc is
// already in place rather than spawning at a stale angle.
const PROXIMITY = 48
// Fraction of the card's half-extent that fades out toward the centre.
const INACTIVE_ZONE = 0.3
// Easing of the arc's angle toward the pointer, as a time constant (ms):
// each frame closes 1 − exp(−dt/τ) of the gap, so it feels the same at any
// refresh rate. 110ms ≈ the old fixed 0.14 per frame at 60Hz (a fixed
// per-frame share ran twice as fast on a 120Hz screen).
const ANGLE_TAU_MS = 110
// A long stall (tab switch, a dropped second) snaps rather than lurches.
const MAX_STEP_MS = 100

/**
 * Card glow: one arc of light rides the edge of whichever card the pointer
 * is nearest. Cards get [data-glow]; the lit one gets
 *   --glow-on     0..1 strength (ramped: fades toward the centre and over
 *                 48px outside the edge, so it never blinks)
 *   --glow-start  the arc's angle in degrees, eased along the shortest arc
 *
 * - ONE delegated pointermove for every card (case studies have ~190), with
 *   a strict read-then-write split per frame.
 * - Exactly ONE card is lit. document.elementFromPoint picks the topmost
 *   card under the pointer (the sticky project stack puts one point inside
 *   all four rects); otherwise the strongest visible card within 48px.
 *   Visibility comes from an IntersectionObserver, so off-screen cards are
 *   never measured.
 * - .memory-card is excluded: its rotation would put the arc up to 7deg off.
 * - Frames run on the GSAP ticker (the engine's loop) and only while there
 *   is work: a pointer move to resolve or an angle still settling. Idle,
 *   it costs nothing.
 *
 * Needs the WebGL canvas to be pointer-events: none (elementFromPoint).
 * Hover-capable fine pointers, motion allowed.
 * @returns {() => void} destroy
 */
export function initCardGlow() {
  if (!hoverFinePointer() || reducedMotion()) return () => {}

  const cards = Array.from(document.querySelectorAll(SELECTOR))
  if (!cards.length) return () => {}
  cards.forEach((card) => card.setAttribute('data-glow', ''))

  const visible = new Set()
  let io = null
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            visible.add(entry.target)
          } else {
            visible.delete(entry.target)
            // Only a card that was ever lit has anything to switch off.
            if (entry.target.style.getPropertyValue('--glow-on')) {
              entry.target.style.setProperty('--glow-on', '0')
            }
            if (entry.target === active) shownOn = '0'
          }
        })
      },
      { rootMargin: PROXIMITY + 'px' },
    )
    cards.forEach((card) => io.observe(card))
  } else {
    cards.forEach((card) => visible.add(card))
  }

  let mouseX = -9999
  let mouseY = -9999
  let active = null
  let targetAngle = 0
  let currentAngle = 0
  let pending = false // a pointer move waits to be resolved
  let settling = false // the arc's angle is still easing toward its target
  let running = false // tick() is on the GSAP ticker
  // The strings last written to the active card. Most frames repeat them
  // (the pointer drifting inside the full-strength zone, the arc settled to
  // a tenth of a degree), and an unchanged value is not written again: each
  // write restyles the card.
  let shownOn = null
  let shownStart = null

  const showOn = (value) => {
    if (value === shownOn) return
    shownOn = value
    active.style.setProperty('--glow-on', value)
  }
  const showStart = () => {
    const value = currentAngle.toFixed(1)
    if (value === shownStart) return
    shownStart = value
    active.style.setProperty('--glow-start', value)
  }

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

  const strengthFor = (rect) => {
    // Distance the pointer sits OUTSIDE the rect, per axis.
    const ox = Math.max(0, rect.left - mouseX, mouseX - rect.right)
    const oy = Math.max(0, rect.top - mouseY, mouseY - rect.bottom)
    const outside = Math.hypot(ox, oy)
    if (outside > PROXIMITY) return 0
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const inner = 0.5 * Math.min(rect.width, rect.height) * INACTIVE_ZONE
    const fromCentre = Math.hypot(mouseX - cx, mouseY - cy)
    const innerRamp = inner > 0 ? clamp01(fromCentre / inner) : 1
    const outerRamp = 1 - clamp01(outside / PROXIMITY)
    return innerRamp * outerRamp
  }

  // READ PHASE: pick the card and its target angle. Never interleaved with writes.
  const measure = () => {
    let best = null
    let bestStrength = 0
    let bestRect = null

    const hit = document.elementFromPoint(mouseX, mouseY)
    const direct = hit && hit.closest ? hit.closest('[data-glow]') : null

    if (direct) {
      const rect = direct.getBoundingClientRect()
      best = direct
      bestRect = rect
      bestStrength = strengthFor(rect)
    } else {
      visible.forEach((card) => {
        const rect = card.getBoundingClientRect()
        const strength = strengthFor(rect)
        if (strength > bestStrength) {
          bestStrength = strength
          best = card
          bestRect = rect
        }
      })
    }

    if (best && bestStrength > 0 && bestRect) {
      const cx = bestRect.left + bestRect.width / 2
      const cy = bestRect.top + bestRect.height / 2
      targetAngle = (Math.atan2(mouseY - cy, mouseX - cx) * 180) / Math.PI + 90
    }
    return { best, bestStrength }
  }

  // WRITE PHASE.
  const write = (best, strength) => {
    const next = best && strength > 0 ? best : null
    if (active && active !== next) showOn('0')
    if (next !== active) {
      // A different card: what it shows is whatever it was left at.
      active = next
      shownOn = active ? active.style.getPropertyValue('--glow-on') : null
      shownStart = active ? active.style.getPropertyValue('--glow-start') : null
    }
    if (active) {
      showOn(strength.toFixed(3))
      showStart()
    }
  }

  // One easing step of the angle, `dt` ms after the last frame. Shortest
  // path around the circle: the +540 normalises a negative difference,
  // since JS % keeps the sign.
  const settle = (dt) => {
    const diff = ((((targetAngle - currentAngle) % 360) + 540) % 360) - 180
    if (Math.abs(diff) < 0.3) {
      currentAngle = targetAngle
      settling = false
    } else {
      const step = dt > MAX_STEP_MS ? MAX_STEP_MS : dt
      currentAngle += diff * (1 - Math.exp(-step / ANGLE_TAU_MS))
    }
    if (active) showStart()
  }

  // GSAP ticker callback: (time in s, deltaTime in ms since the last tick).
  const tick = (time, deltaTime) => {
    if (pending) {
      pending = false
      const { best, bestStrength } = measure()
      write(best, bestStrength)
      if (active) settling = true
    }
    if (settling && active) settle(deltaTime)
    else settling = false
    if (!pending && !settling) sleep()
  }

  const wake = () => {
    if (running) return
    running = true
    gsap.ticker.add(tick)
  }
  const sleep = () => {
    if (!running) return
    running = false
    gsap.ticker.remove(tick)
  }

  const onMove = (event) => {
    mouseX = event.clientX
    mouseY = event.clientY
    pending = true
    wake()
  }

  const clear = () => {
    if (active) {
      showOn('0')
      active = null
      shownOn = null
      shownStart = null
    }
  }

  const offs = [
    listen(document, 'pointermove', onMove, { passive: true }),
    // `document` never receives pointerleave (the old script listened
    // there); the root element does, so leaving the window now clears it.
    listen(document.documentElement, 'pointerleave', clear, { passive: true }),
    listen(document, 'visibilitychange', () => {
      if (document.hidden) clear()
    }),
  ]

  return () => {
    sleep()
    offs.forEach((off) => off())
    io?.disconnect()
    clear()
    cards.forEach((card) => {
      card.removeAttribute('data-glow')
      card.style.removeProperty('--glow-on')
      card.style.removeProperty('--glow-start')
    })
  }
}
