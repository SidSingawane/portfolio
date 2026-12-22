import { reducedMotion } from './env.js'

/**
 * Highlights bento (home): the tile videos play only while #highlights is
 * in view (at least 20% of it), and every return restarts them from 0.
 * Leaving the viewport pauses them. Reduced motion: never play, the poster stays.
 * @returns {() => void} destroy
 */
export function initBentoVideo() {
  const section = document.getElementById('highlights')
  if (!section) return () => {}

  const videos = Array.from(section.querySelectorAll('video'))
  if (!videos.length) return () => {}

  const reduceMotion = reducedMotion()

  const playAll = () => {
    videos.forEach((video) => {
      try {
        video.currentTime = 0
      } catch {
        /* currentTime can throw before metadata loads: ignore */
      }
      if (reduceMotion) return // leave the poster
      // A clip whose download broke stays stuck on its poster: fetch it again.
      if (video.error) video.load()
      const played = video.play()
      if (played && typeof played.catch === 'function') played.catch(() => {})
    })
  }

  const pauseAll = () => {
    videos.forEach((video) => video.pause())
  }

  let playing = false

  if (!('IntersectionObserver' in window)) {
    playAll()
    return pauseAll
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const inView = entry.isIntersecting && entry.intersectionRatio >= 0.2
        if (inView && !playing) {
          playing = true
          playAll()
        } else if (!entry.isIntersecting && playing) {
          playing = false
          pauseAll()
        }
      })
    },
    { threshold: [0, 0.2] },
  )
  observer.observe(section)

  return () => {
    observer.disconnect()
    if (playing) pauseAll()
  }
}
