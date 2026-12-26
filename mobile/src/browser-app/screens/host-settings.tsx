import { useEffect, useMemo, useState } from 'react'
import HostSettingsRoute from '../../../app/host-settings'
import type { HostProfile } from '../../host-catalog/host-profile'
import { loadHosts, peekHosts } from '../../host-catalog/host-store'
import { useAllHostClients } from '../../transport/connection/use-all-host-clients'
import { selectHomeAutoConnectHostIds } from '../../transport/hosts/home-host-auto-connect'

/** The phone's screen only watches what Home connected; a page reloaded here has had no Home yet. */
export default function BrowserHostSettingsRoute() {
  const [hosts, setHosts] = useState<HostProfile[]>(() => peekHosts() ?? [])
  useEffect(() => {
    void loadHosts().then(setHosts)
  }, [])
  const hostIds = useMemo(() => selectHomeAutoConnectHostIds(hosts), [hosts])
  useAllHostClients(hostIds)
  return <HostSettingsRoute />
}
