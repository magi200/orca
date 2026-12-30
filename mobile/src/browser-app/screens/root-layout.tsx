import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { useWindowDimensions, View } from 'react-native'
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { Navigator, useNavigationContainerRef } from 'expo-router'
import { useFollowDeviceUiLocale } from '../../i18n/use-follow-device-ui-locale'
import { SideRailProvider } from '../../layout/side-rail'
import { SideSafeArea } from '../../layout/side-safe-area'
import { ZERO_SAFE_AREA_INSETS } from '../../mobile-web-shell/bridge/page-geometry/bridge-safe-area-insets'
import {
  readBrowserSafeAreaInsets,
  watchBrowserGeometry
} from '../../mobile-web-shell/browser-shell/browser-shell-geometry'
import { LaunchPlaceRestore } from '../../navigation/restore/LaunchPlaceRestore'
import { LAUNCH_PLACE_KEY, launchPlaceReady } from '../../navigation/restore/launch-place-session'
import { useSentWorkspaces } from '../../new-workspace/sent/sent-workspaces'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { PageClientContext } from '../../transport/connection/page-client-context.web'
import { publishAppNavigator, useAppNavigator } from '../app-navigation'
import { publishToPages } from '../computer-pages'
import { openHomePage } from '../home-page'
import { launchHref } from '../launch-address'
import { uncoverApp } from '../launch-cover'
import { OrcaQueryProvider } from '../phone-app/orca-query-provider'
import { RpcClientProvider } from '../phone-app/client-context'
import { ScreenStack, type ScreenKind } from '../screen-stack'
import { NewBuildNotice } from '../new-build-notice'
import { SessionKeeper } from '../session-keeper'
import { browserStorage } from '../stand-ins/async-storage'
import { ComputerUpdateKeeper } from '../updates/computer-update-keeper'

const KINDS: Record<string, ScreenKind> = {
  'mobile-onboarding': 'sheet',
  'new-workspace': 'overlay'
}
const kindOf = (route: { name: string }): ScreenKind => KINDS[route.name] ?? 'push'

const storedLaunchPlace = Promise.resolve(browserStorage.read(LAUNCH_PLACE_KEY))

const SentWorkspaceVisit = lazy(async () => ({
  default: (await import('../../new-workspace/sent/SentWorkspaceVisit')).SentWorkspaceVisit
}))

function WorkspaceNotices() {
  const sent = useSentWorkspaces()
  return sent.length > 0 ? (
    <Suspense fallback={null}>
      <SentWorkspaceVisit />
    </Suspense>
  ) : null
}

export default function BrowserRootLayout() {
  const [home] = useState(openHomePage)
  useFollowDeviceUiLocale()
  return (
    <RpcClientProvider>
      <OrcaQueryProvider>
        <PageClientContext.Provider value={home.client}>
          <BrowserSafeArea>
            <SideRailProvider>
              <SideSafeArea>
                <Navigator>
                  <ScreenStack depth={1} animated kindOf={kindOf} />
                </Navigator>
                <WorkspaceNotices />
                <NewBuildNotice />
              </SideSafeArea>
            </SideRailProvider>
          </BrowserSafeArea>
          <LaunchPlaceRestore stored={storedLaunchPlace} />
          <SessionKeeper />
          <ComputerUpdateKeeper />
          <LaunchScreen />
        </PageClientContext.Provider>
      </OrcaQueryProvider>
    </RpcClientProvider>
  )
}

function onceReady(
  container: ReturnType<typeof useNavigationContainerRef>,
  run: () => void
): () => void {
  let done = false
  const check = () => {
    if (!done && container.isReady()) {
      done = true
      run()
    }
  }
  const stop = container.addListener('state', check)
  check()
  return stop
}

/** Puts the screen the address names over Home, then lifts the launch cover once it is drawn. */
function LaunchScreen(): null {
  const app = useAppNavigator()
  const container = useNavigationContainerRef()
  useEffect(() => {
    publishAppNavigator(app)
    return () => publishAppNavigator(null)
  }, [app])
  const openLaunchHref = useEffectEvent(() => {
    const href = launchHref()
    if (href !== null) {
      app.open(href)
    }
    void launchPlaceReady().then(uncoverApp)
  })
  useEffect(() => onceReady(container, openLaunchHref), [container])
  return null
}

let insets = ZERO_SAFE_AREA_INSETS

function subscribeInsets(onChange: () => void): () => void {
  watchBrowserGeometry(() => {
    const next = readBrowserSafeAreaInsets()
    if (JSON.stringify(next) !== JSON.stringify(insets)) {
      insets = next
      publishToPages((page) => page.publishSafeAreaInsets(next))
      onChange()
    }
  })
  return () => {}
}

function BrowserSafeArea({ children }: { children: ReactNode }) {
  const styles = useThemedStyles(stylesSheet)
  const read = useCallback(() => insets, [])
  useState(() => {
    insets = readBrowserSafeAreaInsets()
  })
  const current = useSyncExternalStore(subscribeInsets, read)
  const { width, height } = useWindowDimensions()
  const frame = useMemo(() => ({ x: 0, y: 0, width, height }), [width, height])
  return (
    <SafeAreaFrameContext.Provider value={frame}>
      <SafeAreaInsetsContext.Provider value={current}>
        <View style={styles.root}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  root: { flex: 1, backgroundColor: colors.bgBase }
}))
