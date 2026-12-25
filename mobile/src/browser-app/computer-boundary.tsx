import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { loadHostCatalog, loadHosts } from '../host-catalog/host-store'
import { publishPageHostProfile } from '../mobile-web-shell/bridge/page-lifecycle/page-host-profile'
import { publishPageDeviceStore } from '../mobile-web-shell/bridge/page-storage/page-device-store'
import { useRouteShown } from '../navigation/route-shown'
import { OrcaQueryProvider } from '../query/orca-query-provider.web'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { RpcClientProvider } from '../transport/connection/client-context.web'
import { useHostClient } from '../transport/connection/host-client-hooks'
import { RememberAppClients } from './app-clients'
import { createComputersStore } from './computers-store'
import { processDeviceStore } from './stand-ins/device-store'
import { computerPage, computerRenames, type ComputerPage } from './computer-pages'

/** Everything under it talks to one computer, over the connection the app already holds to it. */
export function ComputerBoundary({
  hostId,
  transparent = false,
  children
}: {
  hostId: string
  transparent?: boolean
  children: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  const shown = useRouteShown()
  const { client } = useHostClient(hostId)
  const renames = useSyncExternalStore(computerRenames.subscribe, computerRenames.read)
  const [opened, setOpened] = useState<ComputerPage | null>(null)
  const router = useRouter()

  // An old link or a notification can name a computer that is gone; its screen would stay blank.
  const leaveForHome = useEffectEvent(() => router.dismissTo('/'))
  useEffect(() => {
    void loadHostCatalog().then((catalog) => {
      if (!catalog.some(({ id }) => id === hostId)) {
        leaveForHome()
      }
    })
  }, [hostId])

  useEffect(() => {
    if (!client) {
      return
    }
    let stale = false
    const open = async () => {
      const profile = (await loadHosts()).find(({ id }) => id === hostId)
      if (stale || !profile) {
        return
      }
      const next = computerPage(profile, client, addressOnScreen(hostId))
      await next.ready
      if (!stale) {
        publishComputer(next)
        setOpened(next)
      }
    }
    void open()
    return () => {
      stale = true
    }
  }, [client, hostId, renames])

  // Plain functions read these, so they follow the computer on screen.
  useLayoutEffect(() => {
    if (shown && opened) {
      publishComputer(opened)
    }
  }, [shown, opened])

  if (!opened) {
    return transparent ? null : <View style={styles.waiting} />
  }
  return (
    <RememberAppClients>
      <RpcClientProvider client={opened.page.client}>
        <OrcaQueryProvider client={opened.queryClient}>{children}</OrcaQueryProvider>
      </RpcClientProvider>
    </RememberAppClients>
  )
}

const addressOnScreen = (hostId: string) =>
  window.location.pathname.startsWith('/h/')
    ? window.location.href
    : `/h/${encodeURIComponent(hostId)}`

function publishComputer({ store, profile }: ComputerPage): void {
  publishPageDeviceStore(createComputersStore(processDeviceStore(), store))
  publishPageHostProfile(profile)
}

const stylesSheet = themedStyleSheet((colors) => ({
  waiting: { flex: 1, backgroundColor: colors.bgBase }
}))
