import { listen } from './env.js'

/**
 * Mobile drawer, with focus management.
 *
 * .nav-toggle opens/closes it: .nav-open on .site-header and <body>,
 * `inert` on .mobile-drawer-shell while closed, aria-expanded/aria-label on
 * the toggle. While open, Tab is trapped between the toggle and the drawer
 * links, Escape closes it and returns focus to the toggle, and it closes by
 * itself once the viewport is wider than 820px. Drawer links, the drawer
 * CTA and the backdrop close it too.
 *
 * Scrolling: body.nav-open { overflow: hidden } does not stop Lenis, so the
 * drawer also calls scroll.stop() while open and scroll.start() on close.
 * It only restarts a scroll that IT stopped, so a resize (which closes the
 * drawer) can never restart scrolling that the intro has stopped.
 *
 * @param {{ scroll?: { stop(): void, start(): void } }} options
 * @returns {() => void} destroy
 */
export function initDrawer({ scroll } = {}) {
  const header = document.querySelector('.site-header')
  const navToggle = document.querySelector('.nav-toggle')
  const drawerShell = document.querySelector('.mobile-drawer-shell')
  const backdrop = document.querySelector('.mobile-drawer-backdrop')
  if (!header) return () => {}

  const mobileNavMedia = window.matchMedia('(max-width: 820px)')
  let stoppedScroll = false

  const drawerFocusables = () =>
    drawerShell ? Array.from(drawerShell.querySelectorAll('a[href], button:not([disabled])')) : []

  const trapDrawerFocus = (event) => {
    if (event.key !== 'Tab') return
    const focusables = [navToggle, ...drawerFocusables()].filter(Boolean)
    if (!focusables.length) return

    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const isOpen = () => header.classList.contains('nav-open')

  const setNavOpen = (open) => {
    header.classList.toggle('nav-open', open)
    document.body.classList.toggle('nav-open', open)
    if (drawerShell) drawerShell.toggleAttribute('inert', !open)
    if (navToggle) {
      navToggle.setAttribute('aria-expanded', String(open))
      navToggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu')
    }

    if (open) {
      document.addEventListener('keydown', trapDrawerFocus)
      const [firstLink] = drawerFocusables()
      firstLink?.focus({ preventScroll: true })
      if (!stoppedScroll && scroll) {
        stoppedScroll = true
        scroll.stop()
      }
    } else {
      document.removeEventListener('keydown', trapDrawerFocus)
      if (stoppedScroll) {
        stoppedScroll = false
        scroll.start()
      }
    }
  }

  if (drawerShell) drawerShell.toggleAttribute('inert', true)

  const offs = []
  offs.push(listen(navToggle, 'click', () => setNavOpen(!isOpen())))
  document.querySelectorAll('.mobile-drawer-link, .mobile-drawer-cta').forEach((link) => {
    // Runs on the link itself, before the router's document listener, so
    // scrolling is already handed back when the route scroll starts.
    offs.push(listen(link, 'click', () => setNavOpen(false)))
  })
  offs.push(listen(backdrop, 'click', () => setNavOpen(false)))
  offs.push(
    listen(window, 'keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) {
        setNavOpen(false)
        navToggle?.focus()
      }
    }),
  )
  offs.push(
    listen(window, 'resize', () => {
      if (!mobileNavMedia.matches && isOpen()) setNavOpen(false)
    }),
  )

  return () => {
    if (isOpen()) setNavOpen(false)
    document.removeEventListener('keydown', trapDrawerFocus)
    offs.forEach((off) => off())
  }
}
