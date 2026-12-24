import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  onNotificationTap,
  refreshPush
} from '../mobile-web-shell/browser-shell/browser-shell-push'
import {
  browserHostIdOf,
  clearBrowserShellPairing
} from '../mobile-web-shell/browser-shell/browser-shell-pairing'
import { loadHostCatalog } from '../host-catalog/host-store'
import { useRpcClientContext } from '../transport/connection/client-context'
import { appNavigator } from './app-navigation'
import { appSession, checkSession } from './app-session'
import { keepLinking, renewLink } from './computer-list'
import { forgetComputerPage } from './computer-pages'

/** Follows the sign-in while the app is open: lost or refused connections, new keys and tapped notifications. */
export function SessionKeeper(): null {
  const clients = useRpcClientContext()
  const queryClient = useQueryClient()
  useEffect(() => {
    const linked = (hostId: string) => {
      clients.refreshHostClient(hostId)
      void queryClient.invalidateQueries()
    }
    const watch = () => {
      for (const { hostId } of clients.getAllClients()) {
        const state = clients.getState(hostId)
        if (state === 'auth-failed' && hostId !== browserHostIdOf(null)) {
          renewLink(hostId, linked)
        } else if (state !== 'connected' && state !== 'connecting') {
          void checkSession()
        }
      }
    }
    const stopWatching = clients.subscribeAllHosts(watch)
    const stopLinking = appSession().login ? keepLinking(linked) : () => {}
    return () => {
      stopWatching()
      stopLinking()
    }
  }, [clients, queryClient])

  useEffect(() => {
    const { home, login } = appSession()
    if (login) {
      onNotificationTap((href) => appNavigator()?.open(href))
      refreshPush(home, login)
    }
    // Removed computers leave nothing of theirs open; without a sign-in the key goes too.
    const forgetRemoved = () =>
      void loadHostCatalog().then((catalog) => {
        const present = new Set(catalog.map(({ id }) => id))
        for (const { hostId } of clients.getAllClients()) {
          if (!present.has(hostId)) {
            forgetComputerPage(hostId)
          }
        }
        if (!login && !present.has(browserHostIdOf(null))) {
          clearBrowserShellPairing()
        }
      })
    return clients.subscribeAllHosts(forgetRemoved)
  }, [clients])
  return null
}
