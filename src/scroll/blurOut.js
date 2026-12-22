import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

const BLUR = 10 // px of blur when fully faded
const LEAD = 80 // fading starts this many px below the header…
const RANGE = 100 // …and is complete this many px of scroll later

/**
 * Scrubbed blur + fade as `el` scrolls up under the fixed header.
 *
 * Start/end are scroll positions in pixels (not "top 150px" strings) so they
 * can be clamped: text that already sits close to the header when the page
 * loads (the hero headline on short laptop screens) starts perfectly crisp
 * at scroll 0 instead of half-blurred.
 */
export function blurOutUnderHeader(el, headerBottom) {
  const docTop = () => el.getBoundingClientRect().top + window.scrollY
  const start = () => Math.max(0, docTop() - (headerBottom() + LEAD))
  return gsap.fromTo(
    el,
    { opacity: 1, filter: 'blur(0px)' },
    {
      opacity: 0,
      filter: `blur(${BLUR}px)`,
      ease: 'none',
      immediateRender: false,
      scrollTrigger: {
        trigger: el,
        start,
        end: () => start() + RANGE,
        scrub: true,
        // Back above the start line: drop the inline styles so idle text
        // doesn't each keep its own compositing layer. (Plain style removal,
        // not gsap.set — that would create a new tween on every crossing.)
        onLeaveBack: () => {
          el.style.removeProperty('filter')
          el.style.removeProperty('opacity')
        },
      },
    },
  )
}
