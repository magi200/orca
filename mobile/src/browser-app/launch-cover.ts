const COVER_ID = 'orca-launch'
const FADE_MS = 200

/** Lifts the launch picture the page's HTML opens with, once the first screen is drawn beneath it. */
export function uncoverApp(): void {
  const cover = document.getElementById(COVER_ID)
  if (!cover) {
    return
  }
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const fade = cover.animate({ opacity: 0 }, { duration: FADE_MS, fill: 'forwards' })
      fade.onfinish = () => cover.remove()
    })
  )
}
