import { ownsBackGesture } from './app-history'

// UIKit's own numbers: the edge that starts a swipe, and the speed that finishes one short of half way
// (MobileWebShellView.swift ends its page swipe by the same rule).
const EDGE_WIDTH = 24
const LOCK_DISTANCE = 8
const FLING_PX_PER_MS = 0.3

export type SwipeStack = {
  /** Deeper stacks answer first: a computer's own screens before the app's. */
  depth: number
  node: () => HTMLElement | null
  /** Null while there is nothing under the top screen, or it may not be swiped away. */
  begin: () => SwipeDrag | null
}

export type SwipeDrag = {
  move: (progress: number) => void
  end: (completes: boolean, velocityPxPerMs: number) => void
}

const stacks = new Set<SwipeStack>()
let stopListening: (() => void) | null = null

export function registerSwipeStack(stack: SwipeStack): () => void {
  stacks.add(stack)
  stopListening ??= listen()
  return () => {
    stacks.delete(stack)
    if (stacks.size === 0) {
      stopListening?.()
      stopListening = null
    }
  }
}

function listen(): () => void {
  let touch: { id: number; x: number; y: number; target: EventTarget | null } | null = null
  let drag: SwipeDrag | null = null
  let last = { x: 0, at: 0, velocity: 0 }

  const find = (event: TouchEvent) =>
    [...event.changedTouches].find((candidate) => candidate.identifier === touch?.id)

  const start = (event: TouchEvent) => {
    const first = event.touches[0]
    if (event.touches.length !== 1 || !first || first.clientX > EDGE_WIDTH || !ownsBackGesture()) {
      touch = null
      return
    }
    touch = { id: first.identifier, x: first.clientX, y: first.clientY, target: event.target }
    last = { x: first.clientX, at: event.timeStamp, velocity: 0 }
  }

  const beginDrag = (): SwipeDrag | null => {
    const target = touch?.target
    if (!(target instanceof Node)) {
      return null
    }
    const holding = [...stacks]
      .filter((stack) => stack.node()?.contains(target))
      .sort((a, b) => b.depth - a.depth)
    for (const stack of holding) {
      const begun = stack.begin()
      if (begun) {
        return begun
      }
    }
    return null
  }

  const move = (event: TouchEvent) => {
    const point = find(event)
    if (!touch || !point) {
      return
    }
    const dx = point.clientX - touch.x
    if (drag === null) {
      const dy = Math.abs(point.clientY - touch.y)
      if (dy > LOCK_DISTANCE && dy > dx) {
        touch = null
        return
      }
      if (dx < LOCK_DISTANCE) {
        return
      }
      drag = beginDrag()
      if (drag === null) {
        touch = null
        return
      }
      // Rows and sheets under the finger let go, so the swipe never presses or drags them too.
      touch.target?.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }))
    }
    event.preventDefault()
    event.stopPropagation()
    const elapsed = event.timeStamp - last.at
    if (elapsed > 0) {
      last = {
        x: point.clientX,
        at: event.timeStamp,
        velocity: (point.clientX - last.x) / elapsed
      }
    }
    drag.move(Math.min(1, Math.max(0, dx / window.innerWidth)))
  }

  const finish = (event: TouchEvent, cancelled: boolean) => {
    const point = find(event)
    if (!touch || !point) {
      return
    }
    const dx = point.clientX - touch.x
    const ending = drag
    touch = null
    drag = null
    if (ending === null) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const velocity = event.timeStamp - last.at > 100 ? 0 : last.velocity
    ending.end(
      !cancelled &&
        (velocity > FLING_PX_PER_MS || (velocity > -FLING_PX_PER_MS && dx > window.innerWidth / 2)),
      velocity
    )
  }
  const end = (event: TouchEvent) => finish(event, false)
  const cancel = (event: TouchEvent) => finish(event, true)

  const active = { capture: true, passive: false } as const
  document.addEventListener('touchstart', start, { capture: true, passive: true })
  document.addEventListener('touchmove', move, active)
  document.addEventListener('touchend', end, active)
  document.addEventListener('touchcancel', cancel, active)
  return () => {
    document.removeEventListener('touchstart', start, { capture: true })
    document.removeEventListener('touchmove', move, { capture: true })
    document.removeEventListener('touchend', end, { capture: true })
    document.removeEventListener('touchcancel', cancel, { capture: true })
  }
}
