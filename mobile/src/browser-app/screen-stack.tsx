import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Navigator } from 'expo-router'
import {
  PUSH_EASING_CSS,
  PUSH_SLIDE_MS,
  PUSH_UNDER_DIM,
  PUSH_UNDER_SHIFT
} from '../navigation/push-motion'
import { runStackMotion } from '../navigation/host-stack-motion.web'
import {
  BackClaimScopeContext,
  RouteBackActiveContext,
  RouteShownContext,
  useRouteShown
} from '../navigation/route-shown'
import { runPageMotion } from '../components/motion/page-motion.web'
import { readReduceMotion } from '../platform/accessibility/use-reduced-motion.web'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { browserDrewThisBack } from './app-history'
import { pressBackGuard, screenIsGuarded } from './back-guards'
import { registerSwipeStack, type SwipeDrag } from './swipe-back'

type NavigatorContext = ReturnType<typeof Navigator.useContext>
type Route = NavigatorContext['state']['routes'][number]
type Descriptors = NavigatorContext['descriptors']

/** `push` slides from the right, `sheet` rises, `overlay` appears over the screen it leaves showing. */
export type ScreenKind = 'push' | 'sheet' | 'overlay'

type Transition =
  | Readonly<{ kind: 'push'; enteringKey: string; underKey: string }>
  | Readonly<{ kind: 'pop'; leaving: Route; descriptors: Descriptors }>

type Shown = Readonly<{
  routes: readonly Route[]
  descriptors: Descriptors
  transition: Transition | null
}>

function transitionBetween(previous: Shown, next: readonly Route[]): Transition | null {
  const previousTop = previous.routes.at(-1)
  const nextTop = next.at(-1)
  if (!previousTop || !nextTop || previousTop.key === nextTop.key) {
    return null
  }
  const nextKeys = next.map((route) => route.key)
  // Several screens can land at once (a chat over its list); the old top is then under all of them.
  if (nextKeys.includes(previousTop.key)) {
    return { kind: 'push', enteringKey: nextTop.key, underKey: previousTop.key }
  }
  if (previous.routes.some((route) => route.key === nextTop.key)) {
    return { kind: 'pop', leaving: previousTop, descriptors: previous.descriptors }
  }
  return null
}

const shiftUnder = (progress: number) =>
  `translateX(${String(-PUSH_UNDER_SHIFT * 100 * (1 - progress))}%)`

/** The browser's native stack: iOS pushes and pops, and a swipe from the left edge that follows the finger. */
export function ScreenStack({
  depth,
  animated,
  kindOf,
  opensAtOnce
}: {
  depth: number
  animated: boolean
  kindOf: (route: Route) => ScreenKind
  opensAtOnce?: (top: Route, previous: readonly Route[]) => boolean
}) {
  const styles = useThemedStyles(stylesSheet)
  const { state, descriptors, navigation } = Navigator.useContext()
  const routes = state.routes.slice(0, state.index + 1)
  const routeKeys = routes.map((route) => route.key).join('\n')
  const parentShown = useRouteShown()
  const [shown, setShown] = useState<Shown>({ routes, descriptors, transition: null })
  const [dragging, setDragging] = useState(false)
  const nodes = useRef(new Map<string, HTMLElement>())
  const stackNode = useRef<HTMLElement | null>(null)
  // The swipe has already slid the screen away, so its pop must not slide again.
  const swiped = useRef(false)

  // Derived during render, so a pop's first frame still holds the screen that leaves.
  if (shown.routes.map((route) => route.key).join('\n') !== routeKeys) {
    const top = routes.at(-1)
    const still =
      !animated ||
      swiped.current ||
      browserDrewThisBack() ||
      !top ||
      opensAtOnce?.(top, shown.routes) === true
    setShown({ routes, descriptors, transition: still ? null : transitionBetween(shown, routes) })
  }
  const settle = useCallback(() => setShown((now) => ({ ...now, transition: null })), [])
  const { transition } = shown
  const topRoute = routes.at(-1)
  const topKey = topRoute?.key
  const underRoute = routes.at(-2)
  const slots = transition?.kind === 'pop' ? [...routes, transition.leaving] : routes
  const movingRoute = transition?.kind === 'pop' ? transition.leaving : topRoute
  const movingKind = movingRoute ? kindOf(movingRoute) : 'push'

  useLayoutEffect(() => {
    swiped.current = false
    if (transition === null) {
      return
    }
    if (movingKind === 'overlay') {
      settle()
      return
    }
    const push = transition.kind === 'push'
    const moving = nodes.current.get(push ? transition.enteringKey : transition.leaving.key) ?? null
    if (movingKind === 'sheet' && moving && !readReduceMotion()) {
      return runPageMotion(moving, {
        from: { transform: push ? 'translateY(100%)' : 'translateY(0)' },
        to: { transform: push ? 'translateY(0)' : 'translateY(100%)' },
        timing: { duration: PUSH_SLIDE_MS, easing: PUSH_EASING_CSS },
        onSettled: settle
      }).stop
    }
    return runStackMotion({
      kind: transition.kind,
      moving,
      under: nodes.current.get((push ? transition.underKey : topKey) ?? '') ?? null,
      reducedMotion: readReduceMotion(),
      onSettled: settle
    })
  }, [transition, topKey, settle, movingKind])

  const beginSwipe = (): SwipeDrag | null => {
    if (!topRoute || !underRoute || transition !== null || kindOf(topRoute) !== 'push') {
      return null
    }
    const pop = () => {
      navigation.dispatch({ type: 'POP', target: state.key, payload: { count: 1 } })
    }
    if (screenIsGuarded(topRoute.key)) {
      return {
        move: () => {},
        end: (completes) => {
          if (completes && !pressBackGuard(topRoute.key)) {
            pop()
          }
        }
      }
    }
    return startDrag({
      top: () => nodes.current.get(topRoute.key) ?? null,
      under: () => nodes.current.get(underRoute.key) ?? null,
      setDragging,
      pop: () => {
        swiped.current = true
        pop()
      }
    })
  }
  const latestBegin = useRef(beginSwipe)
  useEffect(() => {
    latestBegin.current = beginSwipe
  })
  useEffect(() => {
    if (!parentShown) {
      return
    }
    return registerSwipeStack({
      depth,
      node: () => stackNode.current,
      begin: () => latestBegin.current()
    })
  }, [depth, parentShown])

  return (
    <View
      ref={(view: unknown) => {
        stackNode.current = view instanceof HTMLElement ? view : null
      }}
      style={styles.stack}
    >
      {slots.map((route) => {
        const leaving = transition?.kind === 'pop' && route.key === transition.leaving.key
        const descriptor = leaving ? transition.descriptors[route.key] : descriptors[route.key]
        const isTop = route.key === topKey
        const under =
          (transition?.kind === 'push' && route.key === transition.underKey) ||
          (dragging && route.key === underRoute?.key) ||
          (route.key === underRoute?.key && topRoute !== undefined && kindOf(topRoute) !== 'push')
        return (
          <StackScreen
            key={route.key}
            routeKey={route.key}
            nodes={nodes.current}
            visible={isTop || leaving || under}
            transparent={kindOf(route) === 'overlay'}
          >
            <RouteBackActiveContext value={isTop}>{descriptor?.render()}</RouteBackActiveContext>
          </StackScreen>
        )
      })}
      {transition || dragging ? (
        <View style={styles.tapShield} testID="host-stack-tap-shield" />
      ) : null}
    </View>
  )
}

function startDrag(args: {
  top: () => HTMLElement | null
  under: () => HTMLElement | null
  setDragging: (dragging: boolean) => void
  pop: () => void
}): SwipeDrag {
  args.setDragging(true)
  let progress = 0
  let dim: HTMLElement | null = null
  const place = (next: number) => {
    progress = next
    const top = args.top()
    const under = args.under()
    if (top) {
      top.style.transform = `translateX(${String(next * 100)}%)`
      top.style.boxShadow = '0 0 24px rgba(0,0,0,.2)'
    }
    if (under) {
      under.style.transform = shiftUnder(next)
      dim ??= under.appendChild(dimLayer())
      dim.style.opacity = String(PUSH_UNDER_DIM * (1 - next))
    }
  }
  const clear = () => {
    for (const node of [args.top(), args.under()]) {
      node?.style.removeProperty('transform')
      node?.style.removeProperty('box-shadow')
    }
    dim?.remove()
    args.setDragging(false)
  }
  place(0)
  return {
    move: place,
    end: (completes, velocity) => {
      const target = completes ? 1 : 0
      const distance = Math.abs(target - progress) * window.innerWidth
      const speed = Math.max(Math.abs(velocity), window.innerWidth / PUSH_SLIDE_MS)
      const duration = readReduceMotion()
        ? 0
        : Math.min(PUSH_SLIDE_MS, Math.max(80, distance / speed))
      const timing = { duration, easing: 'cubic-bezier(.2,.8,.4,1)', fill: 'both' as const }
      const top = args.top()
      const slides = [
        top?.animate({ transform: `translateX(${String(target * 100)}%)` }, timing),
        args.under()?.animate({ transform: shiftUnder(target) }, timing),
        dim?.animate({ opacity: PUSH_UNDER_DIM * (1 - target) }, timing)
      ].filter((slide) => slide !== undefined)
      const finish = () => {
        if (completes) {
          args.pop()
        }
        // The pop commits first; a screen that refused to leave then simply reappears in place.
        requestAnimationFrame(() => {
          for (const slide of slides) {
            slide.cancel()
          }
          clear()
        })
      }
      if (slides[0]) {
        slides[0].onfinish = finish
      } else {
        finish()
      }
    }
  }
}

function dimLayer(): HTMLElement {
  const layer = document.createElement('div')
  layer.style.cssText = 'position:absolute;inset:0;background:#000;pointer-events:none;opacity:0'
  return layer
}

function StackScreen({
  routeKey,
  nodes,
  visible,
  transparent,
  children
}: {
  routeKey: string
  nodes: Map<string, HTMLElement>
  visible: boolean
  transparent: boolean
  children: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  const parentShown = useRouteShown()
  return (
    <View
      ref={(view: unknown) => {
        if (view instanceof HTMLElement) {
          nodes.set(routeKey, view)
        } else {
          nodes.delete(routeKey)
        }
      }}
      style={[styles.screen, transparent && styles.transparent, visible ? null : styles.hidden]}
    >
      <BackClaimScopeContext value={routeKey}>
        <RouteShownContext value={visible && parentShown}>{children}</RouteShownContext>
      </BackClaimScopeContext>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  stack: { flex: 1, overflow: 'hidden' },
  screen: { ...StyleSheet.absoluteFill, backgroundColor: colors.bgBase },
  transparent: { backgroundColor: 'transparent' },
  tapShield: { ...StyleSheet.absoluteFill, zIndex: 1 },
  hidden: { display: 'none' }
}))
