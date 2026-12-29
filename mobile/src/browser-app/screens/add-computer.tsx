import { useCallback, useState } from 'react'
import { useFocusEffect, useRouter } from 'expo-router'
import { ListRow } from '../../components/list/ListGroup'
import { TextInputModal } from '../../components/sheets/TextInputModal'
import { loadHostCatalog } from '../../host-catalog/host-store'
import { browserHostIdOf } from '../../mobile-web-shell/browser-shell/browser-shell-pairing'
import { pairWithLink } from '../../mobile-web-shell/browser-shell/browser-shell-pairing-flow'
import { takePastedPairingCode } from '../../pairing/pasted-pairing-code'
import { SettingsNote, SettingsScreen, SettingsSection } from '../../settings/settings-screen-frame'
import { appSession, checkSession } from '../app-session'
import { listAgain, removedComputers, syncComputers } from '../computer-list'
import { useWebAppCopy } from '../web-app-copy'

export default function AddComputerRoute() {
  return appSession().login ? <OfferedComputers /> : <PairWithLink />
}

/** Signed in, the PC says which computers there are; this brings back ones removed on this device. */
function OfferedComputers() {
  const webAppCopy = useWebAppCopy()
  const router = useRouter()
  const [removed, setRemoved] = useState<Awaited<ReturnType<typeof removedComputers>>>([])
  const refresh = useCallback(async () => {
    await checkSession(true)
    await syncComputers()
    setRemoved(await removedComputers())
  }, [])
  useFocusEffect(
    useCallback(() => {
      void refresh()
    }, [refresh])
  )
  return (
    <SettingsScreen title={webAppCopy('addTitle')} onBack={() => router.back()}>
      {removed.length > 0 ? (
        <SettingsSection first title={webAppCopy('removedHere')}>
          {removed.map(({ hostId, name }) => (
            <ListRow
              key={hostId}
              title={name}
              accent
              onPress={() => void listAgain(hostId).then(() => router.back())}
            />
          ))}
        </SettingsSection>
      ) : null}
      <SettingsSection first={removed.length === 0} footer={webAppCopy('addOnComputer')}>
        <ListRow title={webAppCopy('checkAgain')} accent onPress={() => void refresh()} />
      </SettingsSection>
    </SettingsScreen>
  )
}

function PairWithLink() {
  const webAppCopy = useWebAppCopy()
  const router = useRouter()
  const [pasted] = useState(takePastedPairingCode)
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [paired, setPaired] = useState<boolean | null>(null)
  const pair = useCallback(async (link: string) => {
    setAsking(false)
    // The new key replaces the session, so the app starts again with it.
    setProblem(await pairWithLink(link, () => window.location.assign('/mobile-web')))
  }, [])
  useFocusEffect(
    useCallback(() => {
      void loadHostCatalog().then((hosts) =>
        setPaired(hosts.some(({ id }) => id === browserHostIdOf(null)))
      )
      if (pasted !== null) {
        void pair(pasted)
      }
    }, [pair, pasted])
  )
  return (
    <SettingsScreen
      title={webAppCopy('addTitle')}
      onBack={() => router.back()}
      overlays={
        <TextInputModal
          visible={asking}
          title={webAppCopy('pasteLink')}
          onSubmit={(link: string) => void pair(link)}
          onCancel={() => setAsking(false)}
        />
      }
    >
      {problem ? <SettingsNote error>{problem}</SettingsNote> : null}
      {paired === null ? null : paired ? (
        <SettingsNote>{webAppCopy('paired')}</SettingsNote>
      ) : (
        <SettingsSection first footer={webAppCopy('linkNote')}>
          <ListRow title={webAppCopy('pasteLink')} accent onPress={() => setAsking(true)} />
        </SettingsSection>
      )}
    </SettingsScreen>
  )
}
