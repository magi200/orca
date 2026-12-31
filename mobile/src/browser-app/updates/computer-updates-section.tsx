import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { loadHosts, peekHosts } from '../../host-catalog/host-store'
import type { HostProfile } from '../../host-catalog/host-profile'
import { canUpdateOrcaFromPhone } from '../../host-descriptors/host-orca-update-support'
import type { HostOrcaUpdate } from '../../host-screen/identity/updates/host-orca-update'
import { offeredOrcaVersion } from '../../host-screen/identity/updates/host-orca-update-snapshot'
import { useHostOrcaUpdate } from '../../host-screen/identity/updates/use-host-orca-update'
import { ListRow } from '../../components/list/ListGroup'
import { SettingsSection } from '../../settings/settings-screen-frame'
import { startRuntimeStatusProbe } from '../../transport/connection/runtime-status-probe'
import { useAllHostClients } from '../../transport/connection/use-all-host-clients'
import type { HostStatusReply } from '../../transport/hosts/host-status-reply-schema'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { hasReachedAppVersion } from '../../../../src/shared/app-lifecycle/identity/app-version'
import { appSession } from '../app-session'
import { TextButton } from '../text-button'
import { useWebAppCopy, type WebAppCopy } from '../web-app-copy'
import {
  computerUpdateState,
  subscribeComputerUpdates,
  updateRuns,
  type ComputerUpdateState
} from './computer-update-state'
import { canLockPlan } from './computer-update-plan'
import { checkComputer } from './computer-update-check'
import { ComputerUpdateSheet } from './computer-update-sheet'

export function useComputerUpdateState(hostId: string): ComputerUpdateState | null {
  return useSyncExternalStore(subscribeComputerUpdates, () => computerUpdateState(hostId))
}

/** Each computer's OrcaVIP version, whether a newer one is out, and the button that installs it. */
export function ComputerUpdatesSection() {
  const copy = useWebAppCopy()
  const [hosts, setHosts] = useState<HostProfile[]>(() => peekHosts() ?? [])
  useEffect(() => {
    void loadHosts().then(setHosts)
  }, [])
  const hostIds = useMemo(() => hosts.map(({ id }) => id), [hosts])
  const clients = useAllHostClients(hostIds)
  if (hosts.length === 0) {
    return null
  }
  return (
    <SettingsSection title={copy('updatesTitle')} footer={copy('updatesNote')}>
      {hosts.map((host) => {
        const live = clients.find(({ hostId }) => hostId === host.id)
        return (
          <ComputerUpdateRow
            key={host.id}
            hostId={host.id}
            name={host.personalName ?? host.name}
            client={live?.state === 'connected' ? live.client : null}
          />
        )
      })}
    </SettingsSection>
  )
}

function ComputerUpdateRow({
  hostId,
  name,
  client
}: {
  hostId: string
  name: string
  client: RpcClient | null
}) {
  const copy = useWebAppCopy()
  const update = useHostOrcaUpdate(hostId)
  const run = useComputerUpdateState(hostId)
  const [open, setOpen] = useState(false)
  const [attempt, retry] = useState(0)
  const [result, setResult] = useState<{
    client: RpcClient
    confirming: boolean
    status: HostStatusReply | null
    state: 'unknown' | 'manual' | 'ready'
  } | null>(null)
  const active = updateRuns(hostId)
  const confirming = open && !active
  useEffect(() => {
    setResult(null)
    if (!client || active) {
      return
    }
    let cancelled = false
    const unknown = () => setResult({ client, confirming, status: null, state: 'unknown' })
    const stop = startRuntimeStatusProbe(
      client,
      (status) => {
        if (!status) {
          unknown()
          return
        }
        if (
          !canLockPlan() ||
          !appSession().login ||
          !canUpdateOrcaFromPhone(status.capabilities ?? [], status.remoteUpdateSupport)
        ) {
          setResult({ client, confirming, status, state: 'manual' })
          return
        }
        void checkComputer(client, hostId, attempt > 0 && !confirming).then((ok) => {
          if (!cancelled) {
            setResult({ client, confirming, status, state: ok ? 'ready' : 'unknown' })
          }
        })
      },
      unknown
    )
    return () => {
      cancelled = true
      stop()
    }
  }, [client, hostId, attempt, active, confirming])

  const current = result?.client === client && result.confirming === confirming ? result : null
  const checking = client !== null && !current
  const manual =
    current?.state === 'manual' ||
    (current?.state === 'ready' && !update.snapshot?.support.automatic)
  const supported = current?.state === 'ready' && !manual
  const now = (supported && update.snapshot?.appVersion) || current?.status?.appVersion || ''
  const offered = supported ? offeredOrcaVersion(update.snapshot) : null
  const next = offered !== null && !hasReachedAppVersion(now, offered) ? offered : null
  const line = run
    ? stageLine(run, update, copy)
    : !client
      ? copy('computerAway')
      : checking
        ? copy('stageChecking')
        : manual
          ? [now, copy('updateByHand')].filter(Boolean).join(' \u00b7 ')
          : next
            ? copy('versionOut', { now, next })
            : copy(supported ? versionLineKey(update) : 'versionUnknown', { now: now || name })
  const canStart = next !== null
  const refresh = () => retry((n) => n + 1)
  return (
    <>
      <ListRow
        title={name}
        subtitle={line}
        subtitleLines={3}
        busy={checking && !run}
        onPress={
          run || canStart
            ? () => setOpen(true)
            : client && !manual && !checking
              ? refresh
              : undefined
        }
        accessory={
          !run && canStart ? (
            <TextButton
              accent
              label={copy('update')}
              accessibilityLabel={`${copy('update')}: ${name}`}
              onPress={() => setOpen(true)}
            />
          ) : null
        }
      />
      <ComputerUpdateSheet
        visible={open}
        hostId={hostId}
        name={name}
        availability={
          !client
            ? 'away'
            : checking
              ? 'checking'
              : manual
                ? 'manual'
                : supported
                  ? 'ready'
                  : 'unknown'
        }
        onRetry={refresh}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

function versionLineKey(update: HostOrcaUpdate) {
  const status = update.snapshot?.status
  if (status?.state === 'not-available') {
    return status.delayedUpdate ? 'versionHeld' : 'versionNewest'
  }
  return 'versionUnknown'
}

export function stageLine(
  run: ComputerUpdateState,
  { entry, snapshot }: HostOrcaUpdate,
  copy: WebAppCopy
): string {
  switch (run.at) {
    case 'queued':
      return copy('stageQueued')
    case 'away':
      return copy('stageAway')
    case 'ask-again':
      return copy('stageAskAgain')
    case 'failed':
      return copy('stageFailed')
    case 'done':
      return copy('stageDone', { now: run.version })
    case 'current':
      return copy('stageCurrent')
    case 'working': {
      const next = entry?.targetVersion ?? ''
      if (entry?.phase === 'downloading') {
        return copy('stageDownloading', { next, percent: Math.round(entry.progress ?? 0) })
      }
      if (entry?.phase === 'restarting' || entry?.phase === 'downloaded') {
        return copy('stageInstalling', { next })
      }
      return entry?.phase === 'updated'
        ? copy('stageReconnected', { now: snapshot?.appVersion ?? '' })
        : copy('stageChecking')
    }
  }
}
