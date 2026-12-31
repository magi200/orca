import { useState } from 'react'
import { useRouter } from 'expo-router'
import { ListRow } from '../../components/list/ListGroup'
import { ConfirmModal } from '../../components/sheets/ConfirmModal'
import { SettingsNote, SettingsScreen, SettingsSection } from '../../settings/settings-screen-frame'
import { appSession, signOutHere } from '../app-session'
import { useWebAppCopy } from '../web-app-copy'

export default function BrowserAccountRoute() {
  const webAppCopy = useWebAppCopy()
  const router = useRouter()
  const { login } = appSession()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const leave = async () => {
    setAsking(false)
    setBusy(true)
    setFailed(false)
    const done = await signOutHere().catch(() => false)
    setBusy(done)
    setFailed(!done)
  }
  return (
    <SettingsScreen
      title={webAppCopy('signedInAs')}
      onBack={() => router.back()}
      overlays={
        <ConfirmModal
          visible={asking}
          title={webAppCopy('signOutHere')}
          message={webAppCopy('signOutNote')}
          destructive
          confirmLabel={webAppCopy('signOut')}
          onConfirm={() => void leave()}
          onCancel={() => setAsking(false)}
        />
      }
    >
      {failed ? <SettingsNote error>{webAppCopy('signOutFailed')}</SettingsNote> : null}
      {login ? (
        <>
          <SettingsSection first>
            <ListRow title={login.deviceName} subtitle={login.computerName} />
          </SettingsSection>
          <SettingsSection>
            <ListRow
              title={webAppCopy('signOutHere')}
              destructive
              disabled={busy}
              onPress={() => setAsking(true)}
            />
          </SettingsSection>
        </>
      ) : null}
    </SettingsScreen>
  )
}
