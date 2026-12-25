import { useState } from 'react'
import { useGlobalSearchParams } from 'expo-router'
import HostLayout from '../../../app/h/_layout'
import { firstParam } from '../../navigation/route-param-reader'
import { ComputerBoundary } from '../computer-boundary'

export default function BrowserHostLayout() {
  const params = useGlobalSearchParams<{ hostId?: string | string[] }>()
  // Global params follow whichever screen is on top; this computer's screens stay its own beneath another's.
  const [hostId] = useState(() => firstParam(params.hostId))
  return (
    <ComputerBoundary key={hostId} hostId={hostId}>
      <HostLayout />
    </ComputerBoundary>
  )
}
