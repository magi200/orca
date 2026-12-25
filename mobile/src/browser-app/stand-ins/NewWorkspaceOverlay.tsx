import { useEffect } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { HostProtocolGate } from '../../components/host-connection/HostProtocolGate'
import { firstParam } from '../../navigation/route-param-reader'
import { NewWorkspacePageScreen } from '../../new-workspace/NewWorkspacePageScreen'
import { OpenHostListInstead } from '../../new-workspace/open-host-list-instead'
import { ComputerBoundary } from '../computer-boundary'

/** The page's own drawer straight over Home; the phone app first has to load the page that draws it. */
export function NewWorkspaceOverlay({ hostId }: { hostId: string }) {
  const router = useRouter()
  const params = useLocalSearchParams<{ hostId?: string | string[] }>()
  const named = firstParam(params.hostId) === hostId
  // The drawer reads its computer from the route, which the picker only now settled.
  useEffect(() => {
    if (!named) {
      router.setParams({ hostId })
    }
  }, [hostId, named, router])
  return named ? (
    <ComputerBoundary hostId={hostId} transparent>
      <HostProtocolGate
        hostId={hostId}
        transparentWhilePending
        blocked={<OpenHostListInstead hostId={hostId} />}
      >
        <NewWorkspacePageScreen />
      </HostProtocolGate>
    </ComputerBoundary>
  ) : null
}
