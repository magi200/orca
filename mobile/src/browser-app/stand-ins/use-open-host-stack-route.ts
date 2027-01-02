import { useCallback, useContext } from 'react'
import { useNavigation, useNavigationContainerRef, useRouter } from 'expo-router'
import {
  navigateToHostStackRoute,
  type HostStackRootNavigation,
  type HostStackRouteTarget
} from '../../navigation/host-stack-navigation'
import { workspaceExecutionHostsMatch } from '../../navigation/route-param-reader'
import { WorkspacePeerContext } from '../../navigation/workspace-peer-route'
import { useAppNavigator } from '../app-navigation'

/** Every screen is in this one page, so a chat opens in a single step, its computer's list already beneath. */
export function useOpenHostStackRoute(
  _openInHostDocument = false
): (hostId: string, target: HostStackRouteTarget) => void {
  const navigation = useNavigation<HostStackRootNavigation>()
  const container = useNavigationContainerRef()
  const router = useRouter()
  const app = useAppNavigator()
  const peer = useContext(WorkspacePeerContext)
  return useCallback(
    (hostId, target) => {
      const destination =
        peer?.expectedPeerFingerprint &&
        peer.hostId === hostId &&
        workspaceExecutionHostsMatch(peer.executionHost, target.params.executionHost) &&
        !target.params.expectedPeerFingerprint
          ? {
              ...target,
              params: { ...target.params, expectedPeerFingerprint: peer.expectedPeerFingerprint }
            }
          : target
      if (app.topHostId() !== hostId && app.openTarget(hostId, destination)) {
        return
      }
      navigateToHostStackRoute(
        {
          addListener: (event, listener) => navigation.addListener(event, listener),
          dispatch: (action) => navigation.dispatch(action),
          getState: () => (container.isReady() ? container.getRootState() : undefined)
        },
        router,
        hostId,
        destination
      )
    },
    [app, container, navigation, peer, router]
  )
}
