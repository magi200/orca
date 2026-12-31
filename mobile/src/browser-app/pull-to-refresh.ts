import { readReduceMotion } from '../platform/accessibility/use-reduced-motion.web'

const LOCK_DISTANCE = 6
// UIRefreshControl's: how far the list opens to fire, and the gap it keeps while it loads.
const FIRE_DISTANCE = 72
const HOLD_HEIGHT = 60
const SPINNER_SIZE = 20
const SPOKES = 8
const SETTLE_MS = 280
// A refresh that answers at once still shows that it happened.
const SHOWN_AT_LEAST_MS = 500

export type PullToRefresh = {
  setRefreshing: (refreshing: boolean) => void
  detach: () => void
}

/** UIScrollView's rubber band: the further it is pulled, the less it follows. */
function rubberBand(distance: number, height: number): number {
  return (1 - 1 / ((distance * 0.55) / height + 1)) * height
}

function spinner(color: string): { node: HTMLElement; spokes: SVGElement[] } {
  const node = document.createElement('div')
  node.setAttribute('aria-hidden', 'true')
  node.style.cssText =
    `position:absolute;top:0;left:50%;width:${String(SPINNER_SIZE)}px;height:${String(SPINNER_SIZE)}px;` +
    `margin-left:${String(-SPINNER_SIZE / 2)}px;pointer-events:none;opacity:0`
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '-10 -10 20 20')
  const spokes = Array.from({ length: SPOKES }, (_none, index) => {
    const spoke = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    spoke.setAttribute('x', '-1.2')
    spoke.setAttribute('y', '-9.5')
    spoke.setAttribute('width', '2.4')
    spoke.setAttribute('height', '5.4')
    spoke.setAttribute('rx', '1.2')
    spoke.setAttribute('fill', color)
    spoke.setAttribute('transform', `rotate(${String((index * 360) / SPOKES)})`)
    svg.append(spoke)
    return spoke
  })
  node.append(svg)
  return { node, spokes }
}

/** Pulls `list` down inside `box`; `refresher` is null while the screen doesn't refresh. */
export function attachPullToRefresh(
  box: HTMLElement,
  list: HTMLElement,
  color: string,
  refresher: () => (() => void) | null
): PullToRefresh {
  const { node: wheel, spokes } = spinner(color)
  box.prepend(wheel)
  let touch: { id: number; x: number; y: number } | null = null
  let pulling = false
  let refreshing = false
  let holding = false
  let heldSince = 0
  let release: ReturnType<typeof setTimeout> | undefined
  let turning: Animation[] = []
  let offset = 0

  const place = (next: number, animated = false) => {
    offset = next
    const still = !animated || readReduceMotion()
    const moved = still ? 'none' : `transform ${String(SETTLE_MS)}ms cubic-bezier(.2,.8,.2,1)`
    list.style.transition = moved
    list.style.transform = next === 0 ? '' : `translateY(${String(next)}px)`
    wheel.style.transition = still ? 'none' : `${moved}, opacity ${String(SETTLE_MS)}ms`
    wheel.style.transform = `translateY(${String(Math.min(next, HOLD_HEIGHT) / 2 - SPINNER_SIZE / 2)}px)`
    wheel.style.opacity = next === 0 ? '0' : '1'
  }
  const turn = (on: boolean) => {
    for (const animation of turning) {
      animation.cancel()
    }
    turning = on
      ? spokes.map((spoke, index) =>
          spoke.animate([{ opacity: 1 }, { opacity: 0.2 }], {
            duration: 1000,
            iterations: Infinity,
            delay: (index * 1000) / SPOKES - 1000
          })
        )
      : []
  }
  // The spokes appear one by one as the list opens, as the system's do.
  const reveal = (progress: number) => {
    spokes.forEach((spoke, index) => {
      spoke.style.opacity = index / SPOKES < progress ? '1' : '0'
    })
  }
  const rest = () => {
    clearTimeout(release)
    if (pulling || (holding && refreshing)) {
      return
    }
    if (!holding) {
      place(0, true)
      return
    }
    release = setTimeout(
      () => {
        holding = false
        turn(false)
        if (!pulling) {
          place(0, true)
        }
      },
      Math.max(0, heldSince + SHOWN_AT_LEAST_MS - Date.now())
    )
  }
  const fire = (refresh: () => void) => {
    holding = true
    heldSince = Date.now()
    reveal(1)
    turn(true)
    navigator.vibrate?.(10)
    refresh()
    // One that declined never says it began, so it is let go like one that finished.
    rest()
  }

  const start = (event: TouchEvent) => {
    const first = event.touches[0]
    touch =
      event.touches.length === 1 && first && list.scrollTop <= 0 && !holding && refresher() !== null
        ? { id: first.identifier, x: first.clientX, y: first.clientY }
        : null
  }
  const move = (event: TouchEvent) => {
    const point = [...event.changedTouches].find((each) => each.identifier === touch?.id)
    if (!touch || !point || event.defaultPrevented) {
      touch = pulling ? touch : null
      return
    }
    const dy = point.clientY - touch.y
    if (!pulling) {
      const dx = Math.abs(point.clientX - touch.x)
      if (dy < 0 || dx > Math.max(LOCK_DISTANCE, dy) || list.scrollTop > 0 || !event.cancelable) {
        touch = null
        return
      }
      if (dy === 0) {
        return
      }
      // Taken from the first pixel: once Safari starts its own bounce it can't be stopped.
      event.preventDefault()
      if (dy < LOCK_DISTANCE) {
        return
      }
      pulling = true
      reveal(0)
    }
    event.preventDefault()
    const next = rubberBand(Math.max(0, dy - LOCK_DISTANCE), box.clientHeight)
    const base = holding ? HOLD_HEIGHT : 0
    place(Math.max(base, next))
    const refresh = refresher()
    if (!holding) {
      reveal(next / FIRE_DISTANCE)
      if (next >= FIRE_DISTANCE && refresh) {
        fire(refresh)
      }
    }
  }
  const end = () => {
    touch = null
    if (!pulling) {
      return
    }
    pulling = false
    if (holding) {
      place(HOLD_HEIGHT, true)
    }
    rest()
  }

  box.addEventListener('touchstart', start, { passive: true })
  box.addEventListener('touchmove', move, { passive: false })
  box.addEventListener('touchend', end)
  box.addEventListener('touchcancel', end)
  return {
    setRefreshing: (next) => {
      refreshing = next
      // Only a pull opens the gap: a refresh the screen starts by itself doesn't push the list down on iOS either.
      if (holding) {
        rest()
      }
    },
    detach: () => {
      clearTimeout(release)
      turn(false)
      box.removeEventListener('touchstart', start)
      box.removeEventListener('touchmove', move)
      box.removeEventListener('touchend', end)
      box.removeEventListener('touchcancel', end)
      if (offset !== 0) {
        list.style.transform = ''
      }
      wheel.remove()
    }
  }
}
