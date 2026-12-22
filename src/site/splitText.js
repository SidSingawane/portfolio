const TARGETS = ['.hero h1', '.section-heading h2', '.about-copy h3', '.closing-panel h2']

// Marks a heading this module has split. Deliberately NOT data-split: the
// engine's SplitText (src/scroll/TextReveal.js) selects every [data-split].
const DONE = 'data-word-split'

/**
 * Split-text word reveal (the old site's, CSS unchanged): each target
 * heading's words are wrapped so they can slide up out of a mask.
 *
 *   h2[aria-label][data-word-split="done"]
 *     > span.sr-only                       the original text, for readers
 *     > span.split-line[aria-hidden]
 *         > span.split-word > span.split-word-inner (--sw: word index)
 *         + span.split-word-space[aria-hidden] …
 *
 * <br> and inline elements (<em> …) are kept, with their text split inside.
 * The CSS slides .split-word-inner up when an ancestor gains .is-visible:
 * the [data-reveal] section around it (reveal.js), or, for a heading with
 * no such ancestor (or when reveal.js is not running), the heading itself,
 * which then gets .split-host and its own observer.
 *
 * Headings carrying the engine's [data-split] (or inside one) are never
 * touched: the engine splits those itself.
 *
 * The DOM rewrite happens right away; the split-host observers only start
 * once `gate` resolves (like the reveals).
 *
 * @param {{ gate: Promise<void>, withReveals?: boolean }} options
 *   withReveals: whether reveal.js runs on this page (it supplies the
 *   .is-visible of the [data-reveal] ancestors)
 * @returns {() => void} destroy
 */
export function initSplitText({ gate, withReveals = true }) {
  const hosts = []

  document.querySelectorAll(TARGETS.join(',')).forEach((node) => {
    // Inside an engine split, or wrapping one: rewriting innerHTML here
    // would destroy the engine's element either way.
    if (node.closest('[data-split]') || node.querySelector('[data-split]')) return
    if (node.getAttribute(DONE) === 'done') return
    const original = node.textContent.trim()
    if (!original) return

    // Preserve the original for screen readers / copy-paste
    const aria = document.createElement('span')
    aria.className = 'sr-only'
    aria.textContent = original

    const fragment = splitNode(node)
    node.setAttribute('aria-label', original)
    node.setAttribute(DONE, 'done')
    node.innerHTML = ''
    node.appendChild(aria)
    const visual = document.createElement('span')
    visual.className = 'split-line'
    visual.setAttribute('aria-hidden', 'true')
    visual.appendChild(fragment)
    node.appendChild(visual)

    // With no [data-reveal] ancestor to toggle .is-visible, the heading
    // would never animate: make it its own host.
    const revealAncestor = withReveals && node.parentElement ? node.parentElement.closest('[data-reveal]') : null
    if (!revealAncestor) {
      node.classList.add('split-host')
      hosts.push(node)
    }
  })

  if (!hosts.length) return () => {}

  if (!('IntersectionObserver' in window)) {
    hosts.forEach((node) => node.classList.add('is-visible'))
    return () => {}
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        entry.target.classList.add('is-visible')
        observer.unobserve(entry.target)
      })
    },
    { threshold: 0.2, rootMargin: '0px 0px -8% 0px' },
  )

  let destroyed = false
  const begin = () => {
    if (!destroyed) hosts.forEach((node) => observer.observe(node))
  }
  Promise.resolve(gate).then(begin, begin)

  return () => {
    destroyed = true
    observer.disconnect()
  }
}

/** Walk the heading's children, wrapping every word; <br> and inline elements pass through. */
function splitNode(node) {
  const result = document.createDocumentFragment()
  let wordIndex = 0

  const walk = (parent, target) => {
    parent.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        child.textContent.split(/(\s+)/).forEach((token) => {
          if (!token) return
          if (/^\s+$/.test(token)) {
            const space = document.createElement('span')
            space.className = 'split-word-space'
            space.setAttribute('aria-hidden', 'true')
            // a real (collapsible) space, not a fixed-width box: a box
            // wrapped onto the next line with the word and indented it
            // ("Let's have a / ␣word?")
            space.textContent = ' '
            target.appendChild(space)
          } else {
            const word = document.createElement('span')
            word.className = 'split-word'
            const inner = document.createElement('span')
            inner.className = 'split-word-inner'
            inner.style.setProperty('--sw', String(wordIndex++))
            inner.textContent = token
            word.appendChild(inner)
            target.appendChild(word)
          }
        })
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === 'BR') {
          target.appendChild(child.cloneNode(false))
        } else {
          const clone = child.cloneNode(false)
          walk(child, clone)
          target.appendChild(clone)
        }
      }
    })
  }

  walk(node, result)
  return result
}
