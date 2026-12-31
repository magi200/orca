import { use, useMemo } from 'react'
import { useNavigationContainerRef, useRouter } from 'expo-router'
import { getStateForHref } from 'expo-router/build/link/getStateForHref'
import { RouterConfigContext } from 'expo-router/build/global-state/routerConfigContext'
import type { ExpoLinkingOptions } from 'expo-router/build/getLinkingConfig'
import {
  hostStackRouteHref,
  ITEM_ONLY_PARAM,
  opensOverHostList,
  type HostStackRouteTarget
} from '../navigation/host-stack-navigation'

type Router = ReturnType<typeof useRouter>
type Container = ReturnType<typeof useNavigationContainerRef>
type State = Readonly<{ key?: string; index?: number; routes: readonly StateRoute[] }>
type StateRoute = Readonly<{
  key?: string
  name: string
  params?: object
  state?: State
}>

const topOf = (state: State): StateRoute | undefined => state.routes[state.index ?? 0]

/** The app's stack: Expo wraps it in one more navigator of its own. */
function appStack(container: Container): State | null {
  let state: State | undefined = container.isReady() ? container.getRootState() : undefined
  while (state && topOf(state)?.name === '__root') {
    state = topOf(state)?.state
  }
  return state ?? null
}

/** The computer whose screens are on top, or null over Home and settings. */
function topHostId(container: Container): string | null {
  const stack = appStack(container)
  const top = stack && topOf(stack)
  const inner = top?.name === 'h' && top.state ? topOf(top.state) : undefined
  const { hostId }: { hostId?: unknown } = inner?.params ?? {}
  return typeof hostId === 'string' ? decodeURIComponent(hostId) : null
}

// Expo adds these two itself: "Unmatched Route" and a list of every screen.
const NOT_OURS = new Set(['+not-found', '_sitemap'])

function isScreen(href: string, linking: ExpoLinkingOptions | undefined): boolean {
  let state: State | undefined = getStateForHref(href, { segments: [] }, linking)
  let name: string | undefined
  while (state) {
    const top = topOf(state)
    name = top?.name
    state = top?.state
  }
  return name !== undefined && !NOT_OURS.has(name)
}

const hostOfHref = (href: string): string | null => {
  const id = /^\/h\/([^/?#]+)/.exec(href)?.[1]
  return id === undefined ? null : decodeURIComponent(id)
}

export type AppNavigation = {
  /** Opens a screen in the running app; another computer's gets its own place in the stack. */
  open: (href: string, replace?: boolean) => void
  back: () => boolean
}

export type AppNavigator = AppNavigation & {
  /** A computer's screen opened from Home, settings or a notification, its list beneath where iOS puts it. */
  openTarget: (hostId: string, target: HostStackRouteTarget) => boolean
  topHostId: () => string | null
}

function createAppNavigator(
  router: Router,
  container: Container,
  linking: ExpoLinkingOptions | undefined
): AppNavigator {
  return {
    topHostId: () => topHostId(container),
    openTarget: (hostId, target) => {
      const stack = appStack(container)
      if (!stack?.key) {
        return false
      }
      const alone = !opensOverHostList(target) || target.params[ITEM_ONLY_PARAM] === '1'
      const href = hostTargetHref(target)
      const hrefs = alone ? [href] : [`/h/${encodeURIComponent(hostId)}`, href]
      return pushHost(container, linking, stack.key, hrefs)
    },
    open: (href, replace = false) => {
      if (!isScreen(href, linking)) {
        console.warn('[browser-app] no such screen', href)
        return
      }
      const hostId = hostOfHref(href)
      const stack = appStack(container)
      if (hostId === null || hostId === topHostId(container) || !stack?.key) {
        if (replace) {
          router.replace(href)
        } else {
          router.push(href)
        }
        return
      }
      pushHost(container, linking, stack.key, [href])
    },
    back: () => {
      if (!router.canGoBack()) {
        return false
      }
      const stack = appStack(container)
      if (stack?.key && (stack.index ?? 0) > 0) {
        container.dispatch({ type: 'POP', target: stack.key, payload: { count: 1 } })
      } else {
        router.back()
      }
      return true
    }
  }
}

// Expo ignores a nested state it didn't make itself unless every level carries its own mark.
const ROUTER_ACTION_STATE = '__internal__routerActionState'

function nestedStateOf(
  hrefs: readonly string[],
  linking: ExpoLinkingOptions | undefined
): object | null {
  const routes = hrefs.flatMap((href) => {
    let state: State | undefined = getStateForHref(href, { segments: [] }, linking)
    while (state && topOf(state)?.name !== 'h') {
      state = topOf(state)?.state
    }
    const nested = state && topOf(state)?.state
    const route = nested && topOf(nested)
    return route ? [{ name: route.name, params: route.params }] : []
  })
  return routes.length === hrefs.length
    ? { routes, index: routes.length - 1, [ROUTER_ACTION_STATE]: true }
    : null
}

/** One push with everything beneath in place, so a chat slides in over the screen it was opened from. */
function pushHost(
  container: Container,
  linking: ExpoLinkingOptions | undefined,
  target: string,
  hrefs: readonly string[]
): boolean {
  const state = nestedStateOf(hrefs, linking)
  if (state === null) {
    console.warn('[browser-app] no such screen', hrefs.at(-1))
    return false
  }
  const push = { type: 'PUSH', target, payload: { name: 'h', params: {}, state } }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the stack router reads `state` off a PUSH payload (its own linking sends the same shape); only the public type leaves it out.
  container.dispatch(push as Parameters<Container['dispatch']>[0])
  return true
}

export function hostTargetHref(target: HostStackRouteTarget): string {
  const { pathname, params } = hostStackRouteHref(target)
  const query = new URLSearchParams(params)
  const path = pathname.replace(/\[(\w+)\]/g, (_match, name: string) => {
    query.delete(name)
    return encodeURIComponent(params[name] ?? '')
  })
  const search = query.toString()
  return search === '' ? path : `${path}?${search}`
}

export function useAppNavigator(): AppNavigator {
  const router = useRouter()
  const container = useNavigationContainerRef()
  const linking = use(RouterConfigContext)?.linking
  return useMemo(() => createAppNavigator(router, container, linking), [router, container, linking])
}

let current: AppNavigator | null = null

/** For the pages' bridges, which outlive the screens that opened them. */
export function publishAppNavigator(next: AppNavigator | null): void {
  current = next
}

export function appNavigator(): AppNavigator | null {
  return current
}
