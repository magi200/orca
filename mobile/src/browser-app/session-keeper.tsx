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
import { subscribeMobileUiLanguage } from '../i18n/mobile-i18n'
import { loadHostCatalog } from '../host-catalog/host-store'
import { useRpcClientContext } from '../transport/connection/client-context'
import type { ConnectionState } from '../transport/connection/connection-state'
import { appNavigator } from './app-navigation'
import { appSession, checkSession } from './app-session'
import { keepLinking, renewLink } from './computer-list'
import { forgetComputerPage } from './computer-pages'
import { lookForNewBuild } from './newer-build'

/** Follows the sign-in while the app is open: lost or refused connections, new keys and tapped notifications. */
export function SessionKeeper(): null {
  const clients = useRpcClientContext()
  const queryClient = useQueryClient()
  useEffect(() => {
    const linked = (hostId: string) => {
      clients.refreshHostClient(hostId)
      void queryClient.invalidateQueries()
    }
    const heard = (hostId: string, state: ConnectionState) => {
      if (state === 'connected' && hostId === browserHostIdOf(null)) {
        void lookForNewBuild()
      }
      if (state === 'auth-failed' && hostId !== browserHostIdOf(null)) {
        renewLink(hostId, linked)
      } else if (state === 'auth-failed' || state === 'disconnected' || state === 'reconnecting') {
        void checkSession()
      }
    }
    // The all-hosts signal tells of computers coming and going, not of their connections.
    const watched = new Map<string, () => void>()
    const watch = () => {
      const open = new Set(clients.getAllClients().map(({ hostId }) => hostId))
      for (const [hostId, stop] of watched) {
        if (!open.has(hostId)) {
          stop()
          watched.delete(hostId)
        }
      }
      for (const hostId of open) {
        if (!watched.has(hostId)) {
          watched.set(
            hostId,
            clients.subscribeHostState(hostId, (state) => heard(hostId, state))
          )
          heard(hostId, clients.getState(hostId))
        }
      }
    }
    watch()
    const stopWatching = clients.subscribeAllHosts(watch)
    const stopLinking = appSession().login ? keepLinking(linked) : () => {}
    return () => {
      stopWatching()
      for (const stop of watched.values()) {
        stop()
      }
      stopLinking()
    }
  }, [clients, queryClient])

  useEffect(() => {
    const { home, login } = appSession()
    let stopLanguage = () => {}
    if (login) {
      onNotificationTap((href) => appNavigator()?.open(href))
      refreshPush(home, login)
      stopLanguage = subscribeMobileUiLanguage(() => refreshPush(home, login))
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
    const stopHosts = clients.subscribeAllHosts(forgetRemoved)
    return () => {
      stopLanguage()
      stopHosts()
    }
  }, [clients])
  return null
}
