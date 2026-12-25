import { useEffect, useEffectEvent, useState } from 'react'
import { Text, View } from 'react-native'
import { CircleAlert, CircleCheck } from 'lucide-react-native'
import { mobileTuiAgentLabel } from '../../agents/mobile-tui-agents'
import { BottomDrawer } from '../../components/bottom-drawer/BottomDrawer'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { ListGroup, ListRow, SectionHeader } from '../../components/list/ListGroup'
import { SheetHeader } from '../../components/nav-bar/SheetHeader'
import { SheetPrimaryButton } from '../../components/sheets/SheetPrimaryButton'
import { readHostOrcaRestartImpact } from '../../host-screen/identity/updates/host-orca-restart-impact'
import { useHostOrcaUpdate } from '../../host-screen/identity/updates/use-host-orca-update'
import { useRpcClientContext } from '../../transport/connection/client-context'
import { browserHostIdOf } from '../../mobile-web-shell/browser-shell/browser-shell-pairing'
import { spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useWebAppCopy, type WebAppCopy, type WebAppCopyKey } from '../web-app-copy'
import { settleComputerUpdate, startComputerUpdate } from './computer-update'
import { computerUpdateEnded } from './computer-update-keeper'
import type { AcceptedImpact } from './computer-update-plan'
import type { UpdateFailure } from './computer-update-state'
import { stageLine, useComputerUpdateState } from './computer-updates-section'

const ROWS_SHOWN = 5
// Long enough to read "Updated to", then for the sheet to be gone.
const UPDATED_CLOSE_MS = 1_500
const SHEET_GONE_MS = 600

const FAILURE_COPY: Record<UpdateFailure, WebAppCopyKey> = {
  'by-hand': 'failByHand',
  policy: 'failPolicy',
  refused: 'failRefused',
  check: 'failCheck',
  download: 'failDownload',
  install: 'failInstall',
  'not-installed': 'failNotInstalled',
  'not-back': 'failNotBack',
  stopped: 'failStopped'
}

const reloadOnceSheetIsGone = (hostId: string) =>
  setTimeout(() => computerUpdateEnded(hostId), SHEET_GONE_MS)

/** Says what an update will stop and asks once, then follows it to the end. */
export function ComputerUpdateSheet({
  visible,
  hostId,
  name,
  availability,
  onRetry,
  onClose
}: {
  visible: boolean
  hostId: string
  name: string
  availability: 'away' | 'checking' | 'manual' | 'unknown' | 'ready'
  onRetry: () => void
  onClose: () => void
}) {
  const copy = useWebAppCopy()
  const styles = useThemedStyles(stylesSheet)
  const connections = useRpcClientContext()
  const update = useHostOrcaUpdate(hostId)
  const run = useComputerUpdateState(hostId)
  const [impact, setImpact] = useState<AcceptedImpact | null>(null)
  const [retrying, setRetrying] = useState(false)
  const supported = availability === 'ready'
  const asks = run === null || run.at === 'ask-again' || retrying
  useEffect(() => {
    setImpact(null)
    if (!visible || !asks || !supported) {
      return
    }
    let shown = true
    void readHostOrcaRestartImpact(connections, hostId).then((read) => {
      if (shown) {
        setImpact(read)
      }
    })
    return () => {
      shown = false
    }
  }, [visible, asks, supported, connections, hostId])
  const close = () => {
    onClose()
    setRetrying(false)
    if (run?.at !== 'ask-again') {
      settleComputerUpdate(hostId)
    }
  }
  // The page it serves is newer now too, and an open sheet keeps the old one from being replaced.
  const reloads = visible && run?.at === 'done' && hostId === browserHostIdOf(null)
  const closeForReload = useEffectEvent(close)
  useEffect(() => {
    if (!reloads) {
      return
    }
    const timer = setTimeout(() => {
      closeForReload()
      reloadOnceSheetIsGone(hostId)
    }, UPDATED_CLOSE_MS)
    return () => clearTimeout(timer)
  }, [reloads, hostId])
  const start = () => {
    if (impact && supported) {
      setRetrying(false)
      startComputerUpdate(connections, hostId, name, impact, () => computerUpdateEnded(hostId))
    }
  }
  return (
    <BottomDrawer visible={visible} onClose={close}>
      <SheetHeader
        title={copy('confirmTitle')}
        subtitle={name}
        leading={{ label: copy('close'), onPress: close }}
      />
      {asks ? (
        <View>
          <Text style={styles.note}>
            {copy(run?.at === 'ask-again' ? 'confirmMore' : 'confirmWhat')}
          </Text>
          {availability === 'unknown' ? (
            <MobileStateView
              icon={CircleAlert}
              title={copy('failCheck')}
              action={{ label: copy('tryAgain'), onPress: onRetry }}
            />
          ) : availability === 'away' || availability === 'manual' ? (
            <Text style={styles.note}>
              {copy(availability === 'away' ? 'computerAway' : 'failByHand')}
            </Text>
          ) : supported && impact ? (
            <WhatStops impact={impact} copy={copy} />
          ) : (
            <MobileStateView loading title={copy('confirmLooking')} />
          )}
          <View style={styles.footer}>
            <SheetPrimaryButton
              label={copy('confirmUpdate')}
              disabled={!supported || impact === null}
              onPress={start}
            />
          </View>
        </View>
      ) : run.at === 'failed' ? (
        <MobileStateView
          icon={CircleAlert}
          title={copy('stageFailed')}
          message={copy(FAILURE_COPY[run.why])}
          details={run.details}
          action={
            run.why === 'by-hand' || run.why === 'policy' || run.why === 'refused'
              ? null
              : { label: copy('tryAgain'), onPress: () => setRetrying(true) }
          }
        />
      ) : run.at === 'done' || run.at === 'current' ? (
        <MobileStateView icon={CircleCheck} title={stageLine(run, update, copy)} />
      ) : (
        <MobileStateView loading title={stageLine(run, update, copy)} message={copy('keepOpen')} />
      )}
    </BottomDrawer>
  )
}

function WhatStops({ impact, copy }: { impact: AcceptedImpact; copy: WebAppCopy }) {
  const styles = useThemedStyles(stylesSheet)
  if (impact.state === 'unknown') {
    return <Text style={styles.note}>{copy('confirmUnknown')}</Text>
  }
  const { chats, terminalPtyIds, plainSshTerminals = [] } = impact.impact
  const rows = [
    ...chats.map((chat) => {
      const agent = chat.agent ? mobileTuiAgentLabel(chat.agent) : undefined
      return { key: chat.sessionId, title: chat.title ?? agent ?? copy('chat'), subtitle: agent }
    }),
    ...plainSshTerminals.map(({ targetId, label }) => ({
      key: `ssh:${targetId}`,
      title: label ?? copy('sshTerminal'),
      subtitle: copy('sshTerminal')
    })),
    ...(terminalPtyIds.length > 0
      ? [
          {
            key: 'terminals',
            title: copy('terminals', { count: terminalPtyIds.length }),
            subtitle: undefined
          }
        ]
      : [])
  ]
  if (rows.length === 0) {
    return <Text style={styles.note}>{copy('confirmNothing')}</Text>
  }
  const shown = rows.length > ROWS_SHOWN ? rows.slice(0, ROWS_SHOWN - 1) : rows
  return (
    <>
      <SectionHeader title={copy('confirmStops')} />
      <ListGroup>
        {shown.map((row) => (
          <ListRow
            key={row.key}
            title={row.title}
            subtitle={row.subtitle === row.title ? undefined : row.subtitle}
          />
        ))}
        {rows.length > shown.length ? (
          <ListRow key="more" title={copy('andMore', { count: rows.length - shown.length })} />
        ) : null}
      </ListGroup>
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  note: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    ...type.footnote,
    color: colors.textSecondary
  },
  footer: { marginTop: spacing.xl }
}))
