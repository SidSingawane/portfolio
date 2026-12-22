/**
 * Sound: the cue every control answers a press with.
 *
 * Ported verbatim from the old script.js (itself a port of the kobra
 * reference). Pure Web Audio synthesis (oscillator, envelope, filter, gain),
 * no audio files. The data-slot / data-sound attributes and the classify()
 * rules are the reference's wiring, kept as written.
 *
 * Starts ON (the owner's call, 2026-12-22), except under reduced motion, where
 * it starts muted; the speaker button [data-sound-toggle] in the nav mutes it.
 * The choice persists in localStorage ('kobra-sound-muted-v2'; the old key
 * defaulted to muted, so it is left behind; volume in 'kobra-sound-volume') and
 * syncs across tabs. The AudioContext is created on the first real press,
 * since browsers hold audio until the page has been interacted with.
 *
 * Background music: public/assets/audio/space-drone.mp3 (CC0, see CREDITS.md),
 * looped gaplessly through an AudioBufferSourceNode on its own very quiet gain
 * (MUSIC_VOLUME), faded in on the first interaction (press, key, touch or
 * wheel), faded out when muted or when the tab is hidden.
 * Loader cue: loader.js dispatches 'loader:burst' as the ring opens; if audio
 * is already unlocked (the visitor interacted during the loader) it plays
 * loader-swell.mp3, whose peak (0.55 s) lands on the ring's sweep; else skips.
 *
 * Exposes window.sound = { play, setMuted, isMuted, setVolume, names } for
 * anything else on the page (the particle engine could add its own cues).
 */

const STORAGE_KEY = 'kobra-sound-muted-v2'
const VOLUME_KEY = 'kobra-sound-volume'
const DEFAULT_VOLUME = 0.5
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const DEFAULT_MUTED = REDUCED
const AUDIO_BASE = `${import.meta.env.BASE_URL || '/'}assets/audio/`
const MUSIC_URL = `${AUDIO_BASE}space-drone.mp3`
const SWELL_URL = `${AUDIO_BASE}loader-swell.mp3`
const MUSIC_VOLUME = 0.07
const SWELL_VOLUME = 0.22
const FADE_IN_S = 4
const FADE_OUT_S = 0.8

const PATCH = {
  tap: { type: 'sine', freq: 1300, fm: { ratio: 0.5, depth: 100 }, env: { a: 0, d: 0.015, r: 0.005 }, gain: 0.2 },
  select: { type: 'triangle', freq: [900, 780], env: { a: 0.001, d: 0.055 }, gain: 0.26 },
  toggleOn: { type: 'sine', freq: [520, 880], env: { a: 0.002, d: 0.085 }, gain: 0.3 },
  toggleOff: { type: 'sine', freq: [780, 420], env: { a: 0.002, d: 0.085 }, gain: 0.28 },
  open: { type: 'triangle', freq: [320, 620], filter: { type: 'lowpass', freq: 2600 }, env: { a: 0.006, d: 0.13 }, gain: 0.24 },
  close: { type: 'triangle', freq: [560, 300], filter: { type: 'lowpass', freq: 2200 }, env: { a: 0.004, d: 0.11 }, gain: 0.22 },
  tick: { type: 'square', freq: 1400, filter: { type: 'lowpass', freq: 3000 }, env: { d: 0.014 }, gain: 0.1 },
  copy: { type: 'sine', freq: [880, 1320], env: { a: 0.002, d: 0.07 }, gain: 0.22 },
  swoosh: { type: 'triangle', freq: [420, 1040], filter: { type: 'lowpass', freq: 3200 }, env: { a: 0.004, d: 0.12 }, gain: 0.22 },
  chirp: { type: 'sine', freq: [1200, 900], env: { a: 0.001, d: 0.04 }, gain: 0.18 },
  destructive: { type: 'sawtooth', freq: [320, 180], filter: { type: 'lowpass', freq: 1800 }, env: { a: 0.003, d: 0.12 }, gain: 0.2 },
}

// Per-sound pitch jitter, so a run of identical presses never machine-guns.
const JITTER = { tap: 24, select: 18, tick: 12, copy: 10, chirp: 20 }

const TOGGLE_SLOTS = new Set(['switch', 'checkbox', 'toggle', 'toggle-group-item', 'radio-group-item'])

const INTERACTIVE =
  '[data-slot], [data-sound], button, a[href], [role="button"], input[type="checkbox"], input[type="radio"]'

const read = (key, fallback) => {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : v
  } catch {
    return fallback
  }
}

/** @returns {() => void} destroy */
export function initSound() {
  let muted = read(STORAGE_KEY, DEFAULT_MUTED ? '1' : '0') === '1'
  let volume = (() => {
    const n = Number(read(VOLUME_KEY, String(DEFAULT_VOLUME)))
    return Number.isFinite(n) && n > 0 && n <= 1 ? n : DEFAULT_VOLUME
  })()

  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return () => {}

  let ctx = null
  let master = null

  // Built on the first real press: browsers hold audio until the page has
  // been interacted with, so there is nothing to gain by doing it sooner
  // and a console warning to be had.
  const ensureContext = () => {
    if (!ctx) {
      ctx = new Ctx()
      master = ctx.createGain()
      master.gain.value = volume
      master.connect(ctx.destination)
      musicGain = ctx.createGain()
      musicGain.gain.value = 0
      musicGain.connect(ctx.destination)
    }
    if (ctx.state === 'suspended') ctx.resume().then(syncMusic, () => {})
    else syncMusic()
    return ctx
  }

  /* ---- background music + loader cue (decoded once, on demand) ---- */
  let musicGain = null
  let musicSource = null
  const buffers = {}
  const loadBuffer = (url) => {
    if (!buffers[url]) {
      buffers[url] = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then((data) => new Promise((res, rej) => ctx.decodeAudioData(data, res, rej)))
        .catch(() => null)
    }
    return buffers[url]
  }

  const fadeTo = (param, value, seconds) => {
    const now = ctx.currentTime
    param.cancelScheduledValues(now)
    param.setValueAtTime(param.value, now)
    param.linearRampToValueAtTime(value, now + seconds)
  }

  // Music plays only when unmuted, unlocked (context running) and visible.
  function syncMusic() {
    if (!ctx || !musicGain) return
    const want = !muted && ctx.state === 'running' && document.visibilityState === 'visible'
    if (want) {
      if (!musicSource) {
        musicSource = 'pending'
        loadBuffer(MUSIC_URL).then((buf) => {
          if (!buf || musicSource !== 'pending') {
            if (musicSource === 'pending') musicSource = null
            return
          }
          const src = ctx.createBufferSource()
          src.buffer = buf
          src.loop = true
          src.connect(musicGain)
          src.start()
          musicSource = src
          syncMusic()
        })
        return
      }
      if (musicSource !== 'pending') fadeTo(musicGain.gain, MUSIC_VOLUME, FADE_IN_S)
    } else if (musicSource && musicSource !== 'pending') {
      fadeTo(musicGain.gain, 0, FADE_OUT_S)
    }
  }

  const onBurst = () => {
    if (muted || REDUCED || !ctx || ctx.state !== 'running') return
    loadBuffer(SWELL_URL).then((buf) => {
      if (!buf || muted) return
      const src = ctx.createBufferSource()
      const g = ctx.createGain()
      g.gain.value = SWELL_VOLUME
      src.buffer = buf
      src.connect(g)
      g.connect(ctx.destination)
      src.start()
    })
  }
  window.addEventListener('loader:burst', onBurst)

  // Any first gesture unlocks audio (and with it the music).
  const onGesture = () => ensureContext()
  const GESTURES = ['keydown', 'touchend', 'wheel']
  GESTURES.forEach((t) => window.addEventListener(t, onGesture, { passive: true, capture: true }))
  document.addEventListener('visibilitychange', syncMusic)

  const play = (name, opts) => {
    if (muted) return
    const spec = PATCH[name]
    if (!spec) return
    const ac = ensureContext()
    if (!ac || ac.state !== 'running') return

    const now = ac.currentTime
    const env = spec.env || {}
    const attack = env.a || 0.001
    const decay = env.d || 0.05
    const release = env.r || 0.01
    const cents = (opts && opts.detune) || 0
    const jit = JITTER[name] ? (Math.random() * 2 - 1) * JITTER[name] : 0
    const velocity = (opts && opts.velocity) || 1

    const osc = ac.createOscillator()
    osc.type = spec.type
    const [f0, f1] = Array.isArray(spec.freq) ? spec.freq : [spec.freq, null]
    osc.frequency.setValueAtTime(f0, now)
    if (f1 !== null) osc.frequency.exponentialRampToValueAtTime(f1, now + attack + decay)
    osc.detune.setValueAtTime(cents + jit, now)

    let node = osc
    if (spec.filter) {
      const biquad = ac.createBiquadFilter()
      biquad.type = spec.filter.type
      biquad.frequency.setValueAtTime(spec.filter.freq, now)
      node.connect(biquad)
      node = biquad
    }

    const amp = ac.createGain()
    const peak = spec.gain * velocity
    amp.gain.setValueAtTime(0.0001, now)
    amp.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), now + attack)
    amp.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay + release)
    node.connect(amp)
    amp.connect(master)

    // FM sidecar: the reference's tap gets its click from a modulator.
    if (spec.fm) {
      const mod = ac.createOscillator()
      const modGain = ac.createGain()
      mod.frequency.setValueAtTime(f0 * spec.fm.ratio, now)
      modGain.gain.setValueAtTime(spec.fm.depth, now)
      mod.connect(modGain)
      modGain.connect(osc.frequency)
      mod.start(now)
      mod.stop(now + attack + decay + release + 0.02)
    }

    osc.start(now)
    osc.stop(now + attack + decay + release + 0.02)
  }

  /* ---- the reference's classification, kept as written ---- */
  const isOn = (el) => {
    if (el instanceof HTMLInputElement) return el.checked
    return (
      el.getAttribute('aria-checked') === 'true' ||
      el.getAttribute('aria-pressed') === 'true' ||
      el.getAttribute('data-checked') !== null
    )
  }

  const rowPitch = (el) => {
    const siblings = el.parentElement && el.parentElement.children
    if (!siblings) return 0
    return Math.min(Array.prototype.indexOf.call(siblings, el), 7) * 55
  }

  const classify = (el) => {
    const slot = el.dataset.slot || ''

    const named = el.dataset.sound
    if (named && PATCH[named]) return { sound: named }

    if (TOGGLE_SLOTS.has(slot) || el.matches('input[type="checkbox"], input[type="radio"], [aria-pressed]')) {
      return { sound: isOn(el) ? 'toggleOff' : 'toggleOn' }
    }

    if (el.dataset.variant === 'destructive') return { sound: 'destructive' }
    if (slot.endsWith('-close')) return { sound: 'close' }
    if (slot.endsWith('-clear') || slot.endsWith('-remove')) return { sound: 'chirp' }
    if (slot.endsWith('-trigger')) {
      const expanded = el.getAttribute('aria-expanded')
      if (expanded === null) return { sound: 'select' }
      return { sound: expanded === 'true' ? 'close' : 'open' }
    }
    if (slot.endsWith('-item') || slot.endsWith('-link') || slot.endsWith('-option')) {
      return { sound: 'select', detune: rowPitch(el) }
    }
    if (slot === 'button' || el.matches('button, a[href], [role="button"]')) {
      const soft = el.dataset.variant === 'ghost' || el.dataset.variant === 'link'
      return { sound: 'tap', velocity: soft ? 0.78 : 1 }
    }
    return null
  }

  const soundFor = (target) => {
    const el = target && target.closest ? target.closest(INTERACTIVE) : null
    if (!el || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') return null
    return { el, cue: classify(el) }
  }

  // One listener on the document, in capture, so a control that stops
  // propagation still answers the press.
  const onPointerDown = (event) => {
    const found = soundFor(event.target)
    if (!found || !found.cue) {
      // Still unlock the context: the next press should be audible.
      ensureContext()
      return
    }
    play(found.cue.sound, found.cue)
  }
  document.addEventListener('pointerdown', onPointerDown, true)

  /* ---- mute store + the toggle ---- */
  const toggles = Array.from(document.querySelectorAll('[data-sound-toggle]'))

  const paint = () => {
    toggles.forEach((btn) => {
      btn.setAttribute('aria-pressed', muted ? 'true' : 'false')
      btn.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off')
      const svg = btn.querySelector('svg')
      if (svg) svg.setAttribute('data-muted', muted ? 'true' : 'false')
    })
  }

  const setMuted = (next) => {
    const cameBack = muted && !next
    muted = next
    try {
      localStorage.setItem(STORAGE_KEY, muted ? '1' : '0')
    } catch {
      /* private mode: the choice just will not persist */
    }
    paint()
    syncMusic()
    // The reference plays its own cue on unmute, so the control
    // demonstrates what it just switched back on.
    if (cameBack) {
      ensureContext()
      play('swoosh')
    }
  }

  const onToggle = () => setMuted(!muted)
  toggles.forEach((btn) => btn.addEventListener('click', onToggle))

  // Another tab changed the setting.
  const onStorage = (event) => {
    if (event.key === STORAGE_KEY) {
      muted = event.newValue === '1'
      paint()
      syncMusic()
    }
  }
  window.addEventListener('storage', onStorage)

  paint()

  // Mirrors the reference's exported surface for anything else on the page.
  const api = {
    play,
    setMuted,
    isMuted: () => muted,
    setVolume: (v) => {
      volume = v
      if (master) master.gain.value = v
      try {
        localStorage.setItem(VOLUME_KEY, String(v))
      } catch {
        /* ignore */
      }
    },
    names: Object.keys(PATCH),
    // read-only, for debugging: is the loop running, and at what level
    music: () => ({
      context: ctx ? ctx.state : 'none',
      playing: !!musicSource && musicSource !== 'pending',
      loop: !!musicSource && musicSource !== 'pending' && musicSource.loop,
      duration: musicSource && musicSource.buffer ? musicSource.buffer.duration : 0,
      gain: musicGain ? musicGain.gain.value : 0,
    }),
  }
  window.sound = api

  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    toggles.forEach((btn) => btn.removeEventListener('click', onToggle))
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('loader:burst', onBurst)
    GESTURES.forEach((t) => window.removeEventListener(t, onGesture, { capture: true }))
    document.removeEventListener('visibilitychange', syncMusic)
    if (window.sound === api) delete window.sound
    if (ctx) ctx.close().catch(() => {})
  }
}
