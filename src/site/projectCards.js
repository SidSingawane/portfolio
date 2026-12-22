/**
 * Click-anywhere project cards: the whole .project-card opens its case
 * study by clicking its a.project-link, so the page transition and the
 * router see a normal link click. Cards without a real link ("coming soon")
 * are skipped; real links/buttons inside the card navigate themselves; a
 * text selection in progress is never hijacked. Cards get [data-clickable]
 * (the CSS gives them the pointer affordance).
 * @returns {() => void} destroy
 */
export function initProjectCards() {
  const cleanups = []

  document.querySelectorAll('.project-card').forEach((card) => {
    const link = card.querySelector('a.project-link[href]')
    if (!link) return

    card.setAttribute('data-clickable', '')

    const onClick = (event) => {
      if (event.target.closest('a, button')) return
      if (window.getSelection && window.getSelection().toString().length > 0) return
      link.click()
    }
    card.addEventListener('click', onClick)
    cleanups.push(() => {
      card.removeEventListener('click', onClick)
      card.removeAttribute('data-clickable')
    })
  })

  return () => cleanups.forEach((fn) => fn())
}
