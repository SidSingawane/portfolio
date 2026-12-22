/**
 * Copy-to-clipboard buttons (.copy-button[data-copy]: the email in the
 * closing panel, the nav and the mobile drawer). Writes data-copy to the
 * clipboard, flashes the check icon (.is-copied) and announces it through
 * the .copy-live aria-live child, for 1.8s. A visible .copy-text child (the
 * nav tip, the drawer row) swaps its data-idle text for data-done for the
 * same 1.8s, so sighted users get the confirmation in words too.
 * Clipboard API on secure contexts, the old execCommand trick elsewhere
 * (plain-http previews, older browsers). The press sound comes from
 * data-sound="copy" (sound.js).
 * @returns {() => void} destroy
 */
export function initCopyButtons() {
  const cleanups = []

  document.querySelectorAll('.copy-button').forEach((btn) => {
    const live = btn.querySelector('.copy-live')
    const label = btn.querySelector('.copy-text')
    const baseLabel = btn.getAttribute('aria-label') || 'Copy'
    let resetTimer = 0

    const onClick = async (event) => {
      event.preventDefault()
      const text = btn.dataset.copy
      if (!text) return

      let ok = false
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text)
          ok = true
        } else {
          ok = fallbackCopy(text)
        }
      } catch {
        ok = fallbackCopy(text)
      }
      if (!ok) return

      btn.classList.add('is-copied')
      btn.setAttribute('aria-label', 'Copied to clipboard')
      if (live) live.textContent = 'Email copied'
      if (label?.dataset.done) label.textContent = label.dataset.done

      window.clearTimeout(resetTimer)
      resetTimer = window.setTimeout(() => {
        btn.classList.remove('is-copied')
        btn.setAttribute('aria-label', baseLabel)
        if (live) live.textContent = ''
        if (label?.dataset.idle) label.textContent = label.dataset.idle
      }, 1800)
    }

    btn.addEventListener('click', onClick)
    cleanups.push(() => {
      btn.removeEventListener('click', onClick)
      window.clearTimeout(resetTimer)
    })
  })

  return () => cleanups.forEach((fn) => fn())
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.left = '-9999px'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(ta)
  return ok
}
